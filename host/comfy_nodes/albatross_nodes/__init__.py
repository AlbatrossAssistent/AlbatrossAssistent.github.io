# Albatross's own ComfyUI nodes. host/comfy.js copies this folder into ComfyUI's custom_nodes before ComfyUI starts.
#
# AlbatrossProjectPicture: paints the original picture onto the side of a Pixal3D model that faces the camera.
# TRELLIS.2 and Pixal3D colour the model from a voxel grid (1024-2048 cells across), so the baked texture is soft
# even at 4096 px. Pixal3D ties the model to the picture through a known camera (its field of view measured by MoGe),
# so every texel that the camera sees can take its colour straight from the picture's pixels. Texels the camera
# doesn't see (sides at a steep angle, the back, hidden parts) keep the voxel colours; a soft weight blends the two.
#
# The camera is Pixal3D's own: comfy.ldm.trellis2.model (build_proj_transform_matrix, _project_points_to_image,
# _PROJ_GRID_ROTATION), mesh_scale 1, with the picture as ImageCropToMask made it (pad_factor 1.1).

import base64
import io
import json
import math
import logging

import numpy as np
import torch
import torch.nn.functional as F

import comfy.model_management
from comfy.ldm.trellis2.model import build_proj_transform_matrix, _project_points_to_image, _PROJ_GRID_ROTATION
from comfy_extras.nodes_mesh_postprocess import _bake_position_map, _normalize_uvs_to_unit, _seam_fill, fill_holes_v2_fn


def _vertex_normals(v, f):
    """Area-weighted vertex normals. v [N,3], f [F,3] (torch)."""
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    fn = torch.cross(b - a, c - a, dim=-1)
    vn = torch.zeros_like(v)
    for k in range(3):
        vn.index_add_(0, f[:, k], fn)
    return F.normalize(vn, dim=-1, eps=1e-12)


def _sample(img, xy, res):
    """Bilinear sample of img [1,C,H,W] at pixel coords xy [K,2] (the same convention as Pixal3D's back-projection)."""
    ndc = (xy + 0.5) / res * 2.0 - 1.0
    out = F.grid_sample(img, ndc.view(1, -1, 1, 2).to(img.dtype), mode="bilinear", padding_mode="border", align_corners=False)
    return out[0, :, :, 0].T  # [K,C]


def _smooth(x, lo, hi):
    t = ((x - lo) / (hi - lo)).clamp(0, 1)
    return t * t * (3 - 2 * t)


def project_picture(mesh, base_color, image, fov, mask=None, reference_mesh=None, strength=1.0, match=0.5):
    dev = comfy.model_management.get_torch_device()
    H = int(base_color.shape[1])
    base = base_color[0, ..., :3].to(dev).float()

    v = mesh.vertices[0].float()
    f = mesh.faces[0].long()
    if mesh.uvs is None:
        raise ValueError("AlbatrossProjectPicture: the mesh has no UVs (connect UnwrapMesh before it).")
    n_v = int(v.shape[0])
    uv_np = _normalize_uvs_to_unit(mesh.uvs[0, :n_v].detach().cpu().numpy())  # as BakeTextureFromVoxel and ApplyTextureToMesh do
    v_np, f_np = v.detach().cpu().numpy().astype(np.float32), f.detach().cpu().numpy().astype(np.uint32)

    # each texel's place on the surface and its normal. Not snapped onto the dense mesh as the colour bake does: that
    # builds a BVH over millions of triangles on a nearly full GPU (minutes, and it aborted ComfyUI), and the shift is far
    # below one pixel of the picture. The dense mesh's vertices still go into the depth buffer below.
    pos_np, cov_np = _bake_position_map(v_np, f_np, uv_np, H)
    ref = None
    if reference_mesh is not None:
        ref = (reference_mesh.vertices[0].float(), None)
    vn = _vertex_normals(v.to(dev), f.to(dev)).cpu().numpy()
    nrm_np, _ = _bake_position_map(vn, f_np, uv_np, H)

    cov = torch.from_numpy(np.asarray(cov_np)).to(dev)
    pos = torch.as_tensor(np.asarray(pos_np), device=dev).float()[cov]          # [K,3] mesh space (-0.5..0.5)
    nrm = F.normalize(torch.as_tensor(np.asarray(nrm_np), device=dev).float()[cov], dim=-1, eps=1e-12)

    # Pixal3D's camera
    Rg = _PROJ_GRID_ROTATION.to(dev)
    fov_r = torch.tensor([math.radians(float(fov))], device=dev)
    dist = 0.5 / math.tan(float(fov_r[0]) / 2.0)
    T = build_proj_transform_matrix(torch.tensor([dist], device=dev), 1, dev)
    cam = T[0, :3, 3]
    img = image[0, ..., :3].to(dev).float().permute(2, 0, 1)[None]              # [1,3,R,R]
    R = int(img.shape[-1])

    wpos = pos @ Rg.T
    wnrm = nrm @ Rg.T
    xy, depth, inside = _project_points_to_image(wpos[None], T, fov_r, R)
    xy, depth, inside = xy[0], depth[0], inside[0]

    # what the camera sees: a depth buffer from the texels and the dense mesh's vertices, gaps closed by a min filter
    Z = 1024
    pts = [(xy, depth)]
    if ref is not None:
        rxy, rd, _ = _project_points_to_image((ref[0].to(dev) @ Rg.T)[None], T, fov_r, R)
        pts.append((rxy[0], rd[0]))
    zbuf = torch.full((Z * Z,), float("inf"), device=dev)
    for pxy, pd in pts:
        ix = (pxy * (Z / R)).floor().long()
        ok = (ix[:, 0] >= 0) & (ix[:, 0] < Z) & (ix[:, 1] >= 0) & (ix[:, 1] < Z) & (pd > 0)
        zbuf.scatter_reduce_(0, (ix[ok, 1] * Z + ix[ok, 0]), pd[ok], reduce="amin")
    nearest = lambda r: -F.max_pool2d(-zbuf.view(1, 1, Z, Z), 2 * r + 1, stride=1, padding=r).view(-1)
    ix = (xy * (Z / R)).floor().long().clamp(0, Z - 1)
    at = ix[:, 1] * Z + ix[:, 0]
    zt = nearest(3)[at]
    eps = 0.008
    vis = (1.0 - (depth - zt - eps) / eps).clamp(0, 1)
    # beside something nearer (a hand in front of the body) the picture and the model never match to the pixel, and the hand
    # would be painted onto the body behind it: there the model keeps its own colours
    beside = 1.0 - _smooth(depth - nearest(14)[at], 0.03, 0.05)
    vis = torch.where(torch.isfinite(zt), vis * beside, torch.zeros_like(vis))

    # facing the camera
    view = F.normalize(cam[None] - wpos, dim=-1)
    facing = _smooth((wnrm * view).sum(-1), 0.35, 0.8)

    # on the subject (the cut-out's mask, pulled in a few pixels so no background colour bleeds in)
    if mask is not None:
        m = mask[0, ..., 0].to(dev).float()[None, None]
        if m.shape[-1] != R:
            m = F.interpolate(m, size=(R, R), mode="bilinear", align_corners=False)
        m = -F.max_pool2d(-m, 7, stride=1, padding=3)
        subj = _smooth(_sample(m, xy, R)[:, 0], 0.5, 0.95)
    else:
        subj = _smooth(_sample(img, xy, R).amax(-1), 0.02, 0.08)

    w = (vis * facing * subj * inside.float()).clamp(0, 1) * float(strength)
    pic = _sample(img, xy, R)
    vox = base[cov]

    # The picture gives the detail, the model the colour around it: wherever the two differ over a wider area (other light,
    # another white), the picture is moved to the model's colour, all the way where it fades out and by `match` in the middle.
    # So there is no step where the painted part ends.
    if match > 0 and int((w > 0.1).sum()) > 100:
        S, r = 192, 10
        cell = (xy * (S / R)).floor().long().clamp(0, S - 1)
        cell = cell[:, 1] * S + cell[:, 0]
        diff = torch.zeros((S * S, 4), device=dev)
        diff.index_add_(0, cell, torch.cat([(vox - pic) * w[:, None], w[:, None]], 1))
        diff[:, :3] /= diff[:, 3:].clamp_min(1e-6)
        diff[:, 3] = (diff[:, 3] > 0.05).float()
        diff[:, :3] *= diff[:, 3:]
        g = torch.exp(-0.5 * (torch.arange(-2 * r, 2 * r + 1, device=dev) / r) ** 2)
        d = diff.T.view(4, 1, S, S)
        d = F.conv2d(F.conv2d(d, g.view(1, 1, 1, -1), padding=(0, 2 * r)), g.view(1, 1, -1, 1), padding=(2 * r, 0))[:, 0]
        d = (d[:3] / d[3:].clamp_min(1e-6))[None]
        pic = (pic + _sample(d, xy * (S / R), S) * (1.0 - (1.0 - float(match)) * w)[:, None]).clamp(0, 1)

    out = base.clone()
    out[cov] = vox + w[:, None] * (pic - vox)
    out = torch.from_numpy(_seam_fill(out.clamp(0, 1).cpu().numpy(), np.asarray(cov_np)))  # the UV gutters take the new colours too
    wmap = torch.zeros((H, H), device=dev)
    wmap[cov] = w
    logging.info(f"[AlbatrossProjectPicture] fov {float(fov):.1f}, {int(cov.sum())} texels, {float((w > 0.5).float().mean() * 100):.0f}% from the picture")
    return out.float().clamp(0, 1)[None], wmap.cpu()[None, ..., None].expand(-1, -1, -1, 3).contiguous()


class AlbatrossProjectPicture:
    CATEGORY = "3d/mesh"
    RETURN_TYPES = ("IMAGE", "IMAGE")
    RETURN_NAMES = ("base_color", "weight")
    FUNCTION = "run"
    DESCRIPTION = "Paints the original picture onto the side of a Pixal3D model the camera sees (sharper than the voxel colours)."

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "mesh": ("MESH",),
                "base_color": ("IMAGE",),
                "image": ("IMAGE",),
                "fov": ("FLOAT", {"default": 49.13, "min": 1.0, "max": 170.0, "step": 0.01}),
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05}),
                "match": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.05}),
            },
            "optional": {
                "mask": ("IMAGE",),
                "reference_mesh": ("MESH",),
            },
        }

    def run(self, mesh, base_color, image, fov, strength, match, mask=None, reference_mesh=None):
        with torch.no_grad():
            return project_picture(mesh, base_color, image, fov, mask=mask, reference_mesh=reference_mesh, strength=strength, match=match)


# AlbatrossOuterSkin: RemeshMesh (udf) wraps the surface from both sides, so every model gets a second, inside-out skin
# ~2 voxels behind the visible one. It took half of the texture and half of the triangles, and its dark shading showed
# through pinholes as black spots. Both skins usually hang together through small holes, so ComfyUI's own
# drop_inverted_components can't take it away. Here: a face goes when no direction from outside sees it and a seen face
# lies right behind it, facing the other way. Deep folds (unseen, but with no such partner) stay.
def _face_samples(tri, cell):
    """Points covering each triangle no further apart than about a cell."""
    edge = torch.stack([(tri[:, 1] - tri[:, 0]).norm(dim=-1), (tri[:, 2] - tri[:, 1]).norm(dim=-1), (tri[:, 0] - tri[:, 2]).norm(dim=-1)]).amax(0)
    need = (edge / cell).ceil().clamp(1, 64)
    lo = 0
    for n in (1, 2, 4, 8, 16, 32, 64):
        t = tri[(need > lo) & (need <= n)]
        lo = n
        if not t.shape[0]:
            continue
        bc = torch.tensor([[i / n, j / n, (n - i - j) / n] for i in range(n + 1) for j in range(n + 1 - i)], device=tri.device, dtype=tri.dtype)
        for c in t.split(max(1, 4_000_000 // bc.shape[0])):
            yield torch.einsum("sk,fkd->fsd", bc, c).reshape(-1, 3)


def outer_faces(v, f, directions=200, res=1024, gap=0.008):
    """Which faces belong to the outside [F] bool. v [N,3], f [F,3] (torch, any device)."""
    from scipy.spatial import cKDTree
    mid = (v.amax(0) + v.amin(0)) / 2
    rad = float((v - mid).norm(dim=-1).amax().clamp_min(1e-6)) * 1.01
    cell = 2 * rad / res
    tri = v[f] - mid
    cen = tri.mean(1)
    n = F.normalize(torch.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0], dim=-1), dim=-1, eps=1e-20)
    pts = torch.cat(list(_face_samples(tri, cell)))
    seen = torch.zeros(f.shape[0], dtype=torch.int32, device=v.device)
    for k in range(directions):
        z = 1 - 2 * (k + 0.5) / directions
        r, a = math.sqrt(max(0.0, 1 - z * z)), k * 2.399963229728653
        d = torch.tensor([r * math.cos(a), r * math.sin(a), z], device=v.device, dtype=v.dtype)        # towards the eye
        up = torch.tensor([0.0, 0.0, 1.0] if abs(z) < 0.9 else [1.0, 0.0, 0.0], device=v.device, dtype=v.dtype)
        x = F.normalize(torch.linalg.cross(up, d), dim=0)
        axes = torch.stack([x, torch.linalg.cross(d, x)], 1)
        at = lambda q: (((q @ axes) / cell + res / 2).long().clamp(0, res - 1) * torch.tensor([res, 1], device=v.device)).sum(-1)
        front = torch.full((res * res,), -float("inf"), device=v.device, dtype=v.dtype)
        front.scatter_reduce_(0, at(pts), pts @ d, reduce="amax")
        look = torch.nonzero((n @ d) > 0.7)[:, 0]
        c = cen[look]
        seen[look] += ((c @ d) > front[at(c)] - 1.5 * cell).int()
    keep = seen >= 2
    hidden = torch.nonzero(~keep)[:, 0]
    if not hidden.numel() or not keep.any():
        return torch.ones_like(keep)
    # the seen skin right behind it (where its back points), facing the other way
    tk, nk = tri[keep], n[keep]
    bc = torch.tensor([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]], device=v.device, dtype=v.dtype)
    bc = bc / bc.sum(1, keepdim=True)
    sp = torch.einsum("sk,fkd->fsd", bc, tk).reshape(-1, 3).cpu().numpy()
    sn = nk.repeat_interleave(4, 0).cpu().numpy()
    hc, hn = cen[hidden].cpu().numpy(), n[hidden].cpu().numpy()
    dist, idx = cKDTree(sp).query(hc, k=12, distance_upper_bound=gap, workers=-1)
    ok = np.isfinite(dist)
    idx = np.where(ok, idx, 0)
    to = sp[idx] - hc[:, None]
    partner = (ok & ((sn[idx] * hn[:, None]).sum(-1) < -0.3) & ((to * hn[:, None]).sum(-1) < 0)).any(1)
    keep[hidden[torch.from_numpy(~partner).to(hidden.device)]] = True
    return keep


def _drop_specks(f, n_v, least=0.002):
    """Pieces smaller than this share of the biggest one go (scraps of the inner skin)."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    g = f.cpu().numpy()
    _, lab = connected_components(coo_matrix((np.ones(len(g) * 2, dtype=np.int8), (np.r_[g[:, 0], g[:, 1]], np.r_[g[:, 1], g[:, 2]])), shape=(n_v, n_v)), directed=False)
    lab = lab[g[:, 0]]
    size = np.bincount(lab)
    return torch.from_numpy(size[lab] >= max(8, least * size.max())).to(f.device)


class AlbatrossOuterSkin:
    CATEGORY = "3d/mesh"
    RETURN_TYPES = ("MESH",)
    RETURN_NAMES = ("mesh",)
    FUNCTION = "run"
    DESCRIPTION = "Removes the hidden inside-out skin that remeshing leaves behind the visible surface (run before unwrapping)."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"mesh": ("MESH",)}}

    def run(self, mesh):
        try:
            with torch.no_grad():
                dev = comfy.model_management.get_torch_device()
                v, f = mesh.vertices[0].float(), mesh.faces[0].long()
                if mesh.vertices.shape[0] != 1 or mesh.vertex_colors is not None:
                    return (mesh,)
                keep = outer_faces(v.to(dev), f.to(dev)).to(f.device)
                g = f[keep]
                g = g[_drop_specks(g, v.shape[0])]
                share = g.shape[0] / max(1, f.shape[0])
                if share < 0.3:      # not what this is for: better the whole mesh than a broken one
                    logging.warning(f"[AlbatrossOuterSkin] only {share:.0%} seen from outside: left as it is")
                    return (mesh,)
                used, g = torch.unique(g, return_inverse=True)
                logging.info(f"[AlbatrossOuterSkin] {f.shape[0]} faces, {g.shape[0]} on the outside")
                v = v[used]
                # with the inner skin gone the pinholes in the surface are plain holes: closed (perimeter up to 5% of the size)
                v, g, _ = fill_holes_v2_fn(v.to(dev), g.to(dev), max_perimeter=0.05 * float((v.amax(0) - v.amin(0)).norm()), max_verts=48)
                return (type(mesh)(v[None].to(mesh.vertices), g[None].to(mesh.faces)),)
        except Exception as e:       # a nicer texture isn't worth losing the model
            logging.warning(f"[AlbatrossOuterSkin] skipped: {e}")
            return (mesh,)


# AlbatrossLivePreview: what the 3D model really is so far, for the progress card in the chat (host/comfy.js passes it on).
# With image + mask: the subject as it was cut out (a small PNG). With a voxel grid: the rough structure's outer cells, as
# bytes x,y,z with y up and z towards the camera. It only looks: nothing it does changes the model, and it never fails a job.
def cutout_png(image, mask, size=384):
    from PIL import Image
    rgb = image[0, ..., :3].float().cpu().movedim(-1, 0)[None]
    a = mask[0].float().cpu()
    a = (a[..., 0] if a.ndim == 3 else a)[None, None]
    if a.shape[-2:] != rgb.shape[-2:]:
        a = F.interpolate(a, size=rgb.shape[-2:], mode="bilinear")
    px = F.interpolate(torch.cat([rgb, a], 1), size=(size, size), mode="area")[0].movedim(0, -1).clamp(0, 1)
    out = io.BytesIO()
    Image.fromarray((px * 255).round().byte().numpy(), "RGBA").save(out, "PNG")
    return base64.b64encode(out.getvalue()).decode()


def outer_cells(data, z_up=False):
    """The filled cells with an empty neighbour. data [N,N,N] -> (N, uint8 [K,3])."""
    g = data > 0.5
    if z_up:                                       # the same turn as ComfyUI's VaeDecodeShapeTrellis: (x, y, z) -> (x, z, -y)
        g = g.permute(0, 2, 1).flip(2)
    p = F.pad(g, (1, 1, 1, 1, 1, 1))
    inside = p[2:, 1:-1, 1:-1] & p[:-2, 1:-1, 1:-1] & p[1:-1, 2:, 1:-1] & p[1:-1, :-2, 1:-1] & p[1:-1, 1:-1, 2:] & p[1:-1, 1:-1, :-2]
    return g.shape[0], torch.nonzero(g & ~inside).to(torch.uint8).cpu().numpy()


class AlbatrossLivePreview:
    CATEGORY = "3d/mesh"
    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    DESCRIPTION = "Sends the cut-out or the rough structure to the progress card in Moonbase."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}, "optional": {"image": ("IMAGE",), "mask": ("IMAGE",), "voxel": ("VOXEL",), "z_up": ("BOOLEAN", {"default": False})}}

    def run(self, image=None, mask=None, voxel=None, z_up=False):
        try:
            j = {}
            if image is not None and mask is not None:
                j["cutout"] = cutout_png(image, mask)
            if voxel is not None:
                n, cells = outer_cells(voxel.data[0], z_up)
                j["voxels"] = {"n": n, "cells": base64.b64encode(cells.tobytes()).decode()}
            return {"ui": {"albatross": [json.dumps(j)]}}
        except Exception as e:
            logging.warning(f"[AlbatrossLivePreview] skipped: {e}")
            return {"ui": {"albatross": []}}


NODE_CLASS_MAPPINGS = {"AlbatrossLivePreview": AlbatrossLivePreview, "AlbatrossProjectPicture": AlbatrossProjectPicture, "AlbatrossOuterSkin": AlbatrossOuterSkin}
NODE_DISPLAY_NAME_MAPPINGS = {"AlbatrossLivePreview": "Albatross: Live Preview", "AlbatrossProjectPicture": "Albatross: Project Picture onto Mesh", "AlbatrossOuterSkin": "Albatross: Outer Skin Only"}
