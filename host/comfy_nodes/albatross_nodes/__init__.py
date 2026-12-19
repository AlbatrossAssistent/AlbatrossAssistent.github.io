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

import math
import logging

import numpy as np
import torch
import torch.nn.functional as F

import comfy.model_management
from comfy.ldm.trellis2.model import build_proj_transform_matrix, _project_points_to_image, _PROJ_GRID_ROTATION
from comfy_extras.nodes_mesh_postprocess import _bake_position_map, _normalize_uvs_to_unit, _seam_fill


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
    Z = 512
    pts = [(xy, depth)]
    if ref is not None:
        rxy, rd, _ = _project_points_to_image((ref[0].to(dev) @ Rg.T)[None], T, fov_r, R)
        pts.append((rxy[0], rd[0]))
    zbuf = torch.full((Z * Z,), float("inf"), device=dev)
    for pxy, pd in pts:
        ix = (pxy * (Z / R)).floor().long()
        ok = (ix[:, 0] >= 0) & (ix[:, 0] < Z) & (ix[:, 1] >= 0) & (ix[:, 1] < Z) & (pd > 0)
        zbuf.scatter_reduce_(0, (ix[ok, 1] * Z + ix[ok, 0]), pd[ok], reduce="amin")
    zimg = zbuf.view(1, 1, Z, Z)
    zimg = -F.max_pool2d(-zimg, 5, stride=1, padding=2)
    zs = zimg.view(-1)
    ix = (xy * (Z / R)).floor().long().clamp(0, Z - 1)
    zt = zs[ix[:, 1] * Z + ix[:, 0]]
    eps = 0.012
    vis = (1.0 - (depth - zt - eps) / eps).clamp(0, 1)
    vis = torch.where(torch.isfinite(zt), vis, torch.zeros_like(vis))

    # facing the camera
    view = F.normalize(cam[None] - wpos, dim=-1)
    facing = _smooth((wnrm * view).sum(-1), 0.25, 0.75)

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

    # the picture's overall colour moved part of the way to the model's, so the two meet without a step
    sel = w > 0.5
    if match > 0 and int(sel.sum()) > 100:
        pic = (pic + (vox[sel].mean(0) - pic[sel].mean(0)) * float(match)).clamp(0, 1)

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


NODE_CLASS_MAPPINGS = {"AlbatrossProjectPicture": AlbatrossProjectPicture}
NODE_DISPLAY_NAME_MAPPINGS = {"AlbatrossProjectPicture": "Albatross: Project Picture onto Mesh"}
