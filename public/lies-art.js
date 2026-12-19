"use strict";
(() => {
  // All artwork is drawn on integer grids and enlarged with nearest-neighbor sampling.
  const cache = new Map();
  function sprite(key, w, h, paint) {
    if (!cache.has(key)) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext("2d");
      const rect = (x, y, b, d, color) => {
        c.fillStyle = color;
        c.fillRect(Math.floor(x), Math.floor(y), Math.ceil(b), Math.ceil(d));
      };
      paint(rect);
      cache.set(key, canvas.toDataURL());
    }
    return '<img alt="" draggable="false" width="' + w + '" height="' + h + '" src="' + cache.get(key) + '">';
  }
  const ink = "#161327",
    paper = "#fff2cb",
    gold = "#ffc96b",
    red = "#bf3644";
  const glyphs = {
    "♠": [
      "000010000",
      "000111000",
      "001111100",
      "011111110",
      "111111111",
      "111111111",
      "011101110",
      "000010000",
      "000111000",
    ],
    "♥": ["011000110", "111101111", "111111111", "111111111", "011111110", "001111100", "000111000", "000010000"],
    "♦": [
      "000010000",
      "000111000",
      "001111100",
      "011111110",
      "111111111",
      "011111110",
      "001111100",
      "000111000",
      "000010000",
    ],
    "♣": [
      "000111000",
      "001111100",
      "001111100",
      "011111110",
      "111111111",
      "111111111",
      "011101110",
      "000010000",
      "000111000",
    ],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    10: ["0100110", "1101001", "0101001", "0101001", "0101001", "0101001", "1110110"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    L: ["11000", "11000", "11000", "11000", "11000", "11000", "11111"],
    I: ["1111", "0110", "0110", "0110", "0110", "0110", "1111"],
    E: ["11111", "11000", "11000", "11110", "11000", "11000", "11111"],
    S: ["01111", "11000", "11000", "01110", "00011", "00011", "11110"],
    G: ["01111", "11000", "11000", "11011", "11011", "11011", "01110"],
    N: ["11001", "11101", "11101", "11111", "10111", "10111", "10011"],
    Ü: ["110011", "000000", "110011", "110011", "110011", "110011", "110011", "110011", "011110"],
  };
  function stamp(r, char, x, y, color, scale = 1, flip = false) {
    const lines = glyphs[char];
    lines.forEach((s, j) =>
      [...s].forEach((v, i) => {
        if (v === "1")
          r(
            x + (flip ? s.length - i - 1 : i) * scale,
            y + (flip ? lines.length - j - 1 : j) * scale,
            scale,
            scale,
            color,
          );
      }),
    );
  }
  function title(de) {
    const word = de ? "LÜGEN" : "LIES";
    return sprite(word, de ? 30 : 23, 13, (r) => {
      let x = 0;
      for (const letter of word) {
        const y = letter === "Ü" ? 0 : 2;
        stamp(r, letter, x + 1, y + 3, ink);
        stamp(r, letter, x, y + 2, "#7e3636");
        stamp(r, letter, x, y + 1, "#e68745");
        stamp(r, letter, x, y, "#ffe7a4");
        x += glyphs[letter][0].length + 1;
      }
    });
  }
  function card(text, de) {
    const suit = text?.slice(-1),
      rank = text?.slice(0, -1);
    return sprite((text || "back") + de, 32, 46, (r) => {
      r(2, 0, 28, 46, ink);
      r(0, 2, 32, 42, ink);
      r(1, 1, 30, 44, ink);
      r(2, 2, 28, 42, "#d99a61");
      r(1, 3, 30, 39, paper);
      r(3, 1, 26, 42, paper);
      if (!text) {
        r(3, 3, 26, 39, "#862741");
        r(4, 4, 24, 37, "#db6547");
        r(5, 5, 22, 35, "#982943");
        for (let j = 6; j < 40; j += 4)
          for (let i = 6; i < 27; i += 4) {
            r(i, j, 1, 1, gold);
            r(i + 1, j + 1, 2, 2, "#ca5350");
          }
        for (let j = -9; j <= 9; j++) {
          const v = 9 - Math.abs(j);
          r(16 - v, 22 + j, 2 * v + 1, 1, gold);
          if (v > 1) r(18 - v, 22 + j, 2 * v - 3, 1, "#79253d");
        }
        stamp(r, "♠", 12, 18, paper);
        return;
      }
      const color = "♥♦".includes(suit) ? red : ink;
      const name = de ? { Q: "D", J: "B" }[rank] || rank : rank;
      stamp(r, name, 3, 4, color);
      stamp(r, name, 29 - glyphs[name][0].length, 34, color, 1, true);
      stamp(r, suit, 7, 14, color, 2);
      if (["K", "J", "Q"].includes(rank)) {
        r(13, 10, 7, 2, "#c07c2f");
        for (let i = 0; i < 3; i++) r(13 + i * 3, 8, 1, 2, "#c07c2f");
      }
    });
  }
  const skin = ["#efae73", "#ffd099", "#b26b4a", "#e9ac7e", "#96523e", "#f4b886", "#c78453", "#ffd5a1"];
  const jackets = ["#db8b43", "#b84451", "#417c9a", "#447862", "#b9603b", "#8e5c9d", "#487f7f", "#c05b77"];
  function fingers() {
    return sprite("fingers", 26, 19, (r) => {
      const shade = "#b76143",
        tone = skin[0],
        light = "#ffda98";
      // Four bent fingers and a thumb seen from the player's side.
      r(3, 8, 15, 8, ink);
      r(6, 5, 12, 9, ink);
      for (const [x, y] of [
        [4, 7],
        [7, 4],
        [10, 2],
        [13, 1],
      ]) {
        r(x, y, 4, 9, ink);
        r(x + 1, y - 1, 2, 1, ink);
        r(x + 1, y, 2, 8, shade);
        r(x + 1, y, 2, 4, tone);
        r(x + 1, y, 2, 1, light);
      }
      r(5, 9, 12, 5, tone);
      r(8, 7, 8, 4, tone);
      r(11, 5, 5, 4, tone);
      r(4, 10, 2, 5, shade);
      r(6, 13, 10, 2, shade);
      r(15, 9, 5, 5, ink);
      r(18, 7, 5, 5, ink);
      r(20, 6, 3, 2, ink);
      r(23, 7, 1, 3, ink);
      r(15, 10, 4, 3, tone);
      r(18, 9, 3, 2, tone);
      r(20, 7, 3, 3, tone);
      r(21, 7, 2, 1, light);
      r(13, 11, 2, 1, shade);
      r(15, 13, 3, 1, shade);
      r(2, 14, 13, 5, ink);
      r(1, 16, 15, 3, ink);
      r(4, 14, 9, 1, light);
      r(3, 15, 11, 1, paper);
      r(3, 17, 11, 2, jackets[0]);
      r(5, 17, 2, 2, gold);
      r(11, 17, 3, 2, "#994938");
    });
  }
  function hand(i, holding) {
    return sprite("hand" + i + holding, 16, 14, (r) => {
      const tone = skin[i];
      // Cuff, packet of cards, curled fingers and thumb.
      r(0, 8, 7, 6, ink);
      r(0, 9, 5, 4, jackets[i]);
      r(4, 9, 2, 4, paper);
      if (holding) {
        r(6, 1, 8, 11, ink);
        r(7, 2, 6, 9, paper);
        r(8, 0, 8, 11, ink);
        r(9, 1, 6, 9, paper);
        r(10, 2, 4, 7, red);
        r(11, 4, 2, 3, gold);
        r(10, 5, 4, 1, gold);
      }
      r(5, 7, 7, 6, ink);
      r(6, 6, 4, 6, ink);
      r(6, 8, 5, 4, tone);
      r(9, 8, 4, 4, ink);
      r(9, 9, 3, 2, tone);
      r(7, 6, 4, 3, ink);
      r(7, 7, 3, 2, tone);
      r(8, 7, 2, 1, "#fff2cb99");
      r(9, 10, 3, 1, "#77353777");
    });
  }
  function face(i, expression = "") {
    return sprite("face" + i + expression, 24, 24, (r) => {
      const tone = skin[i],
        hair = ["#613240", "#a03937", "#231b2f", "#e7ac55", "#2c1f36", "#6e3844", "#c7aec0", "#4b2a34"][i],
        coat = jackets[i];
      r(5, 19, 14, 5, ink);
      r(2, 21, 20, 3, ink);
      r(4, 22, 16, 2, coat);
      r(7, 20, 10, 4, coat);
      r(10, 19, 4, 3, tone);
      r(11, 22, 2, 2, paper);
      r(5, 5, 14, 12, ink);
      r(4, 9, 16, 6, ink);
      r(7, 15, 10, 5, ink);
      r(8, 17, 8, 4, ink);
      r(6, 7, 12, 9, tone);
      r(8, 15, 8, 3, tone);
      r(9, 17, 6, 2, tone);
      r(5, 11, 14, 3, tone);
      r(6, 2, 12, 5, ink);
      r(4, 4, 16, 6, ink);
      r(6, 4, 12, 4, hair);
      r(8, 3, 8, 3, hair);
      r(5, 6, 3, 5, hair);
      r(16, 6, 3, 4, hair);
      r(7, 7, 4 + (i % 4), 2, hair);
      r(7, 4, 6, 1, "#fff5b34d");
      if (i === 1 || i === 5) {
        r(3, 6, 3, 13, hair);
        r(18, 6, 3, 13, hair);
        r(18, 7, 4, 2, gold);
      }
      if (i === 0 || i === 4 || i === 7) {
        r(6, 2, 12, 5, ink);
        r(8, 1, 8, 5, coat);
        r(7, 3, 10, 4, coat);
        r(3, 6, 18, 2, ink);
        r(7, 5, 10, 1, gold);
        r(3, 6, 18, 1, coat);
      }
      for (const x of [8, 14]) {
        r(x, 11, 2, 3, ink);
        r(x, 11, 1, 1, paper);
        r(x, 10, 3, 1, hair);
      }
      r(10, 16, 4, 1, "#853d38");
      if (i === 2 || i === 6) {
        r(6, 14, 2, 3, hair);
        r(8, 17, 8, 3, hair);
        r(16, 14, 2, 3, hair);
        r(9, 15, 6, 1, hair);
      }
      if (i === 3 || i === 6) {
        r(6, 10, 12, 1, ink);
        for (let x of [6, 13]) {
          r(x, 11, 1, 3, ink);
          r(x + 4, 11, 1, 3, ink);
          r(x, 14, 5, 1, ink);
        }
      }
      if (expression === "grin") {
        // Squint, raised eyebrow, lopsided gap-toothed smile.
        r(8, 11, 2, 3, tone);
        r(8, 12, 2, 1, ink);
        r(7, 13, 1, 1, ink);
        r(10, 13, 1, 1, ink);
        r(14, 9, 3, 1, ink);
        r(6, 14, 2, 1, "#d95452");
        r(16, 14, 2, 1, "#d95452");
        r(7, 15, 10, 2, ink);
        r(8, 17, 8, 1, ink);
        r(9, 18, 6, 1, ink);
        r(8, 15, 8, 1, paper);
        r(9, 16, 6, 1, paper);
        r(13, 15, 1, 2, ink);
        r(10, 17, 4, 1, "#ea675c");
        r(16, 14, 1, 1, ink);
      } else if (expression === "hesitate") {
        for (const x of [8, 14]) {
          r(x, 11, 2, 3, paper);
          r(x + 1, 12, 1, 2, ink);
        }
        r(10, 16, 4, 1, tone);
        r(10, 16, 2, 1, ink);
        r(12, 17, 2, 1, ink);
        r(18, 9, 1, 2, "#bdfaff");
        r(17, 11, 3, 2, "#5cc2e8");
        r(18, 11, 1, 1, paper);
      } else if (expression === "knock") {
        r(8, 10, 2, 1, ink);
        r(10, 11, 1, 1, ink);
        r(13, 11, 1, 1, ink);
        r(14, 10, 2, 1, ink);
        r(10, 16, 5, 1, ink);
        r(14, 15, 2, 1, ink);
      }
    });
  }
  function valley() {
    return sprite("alps", 420, 152, (r) => {
      let state = 457;
      const rnd = (n) => Math.floor(((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296) * n);
      ["#181c3a", "#242a52", "#42416b", "#6a5077", "#a86275", "#de8067", "#ffb469"].forEach((color, i) =>
        r(0, i * 14, 420, 15, color),
      );
      for (let i = 0; i < 130; i++) r(rnd(420), rnd(61), 1, 1, i % 4 ? "#c3b0be" : "#fff2ce");
      for (let j = -14; j <= 14; j++) {
        let v = Math.round(Math.sqrt(196 - j * j));
        r(308 - v, 30 + j, 2 * v + 1, 1, "#ffe4a0");
      }
      for (let i = 0; i < 24; i++) r(rnd(420), 39 + rnd(41), 5 + rnd(47), 1 + rnd(2), "#f3a58066");
      const peaks = [
        [0, 37],
        [35, 54],
        [70, 20],
        [107, 60],
        [121, 44],
        [168, 81],
        [200, 54],
        [222, 64],
        [263, 30],
        [302, 66],
        [336, 44],
        [349, 49],
        [396, 18],
        [420, 44],
      ];
      for (let i = 1; i < peaks.length; i++) {
        let [a, b] = peaks[i - 1],
          [x, y] = peaks[i];
        for (let j = a; j < x; j++) {
          const h = Math.round(b + ((y - b) * (j - a)) / (x - a)) + rnd(3);
          r(j, h, 1, 105 - h, y > b ? "#3f355a" : "#534673");
          if (h < 48 + rnd(6)) r(j, h, 1, 2 + rnd(8) + Math.floor((50 - h) / 2), y > b ? "#8e7699" : "#f3af93");
        }
      }
      r(0, 97, 420, 55, "#284061");
      for (let i = 0; i < 400; i++) {
        const x = rnd(420);
        r(x, 98 + rnd(52), 1 + rnd(9), 1, Math.abs(x - 307) < 18 ? "#faaa7466" : "#8686aa55");
      }
      function tree(x, y, h, color) {
        r(x - 1, y - h, 2, h, color);
        for (let l = 0; l < h - 2; l++) {
          const w = Math.floor(l * 0.22 * (0.6 + (l % 6) * 0.09));
          r(x - w, y - h + l, w * 2 + 1, 1, color);
        }
      }
      for (let x = 0; x < 420; x += 2) tree(x, 97, 4 + rnd(10) + Math.floor(Math.abs(238 - x) / 9), "#20203e");
      for (let x = 0; x < 420; x += 6) if (x < 173 || x > 340) tree(x, 123, 20 + rnd(38), "#10182d");
      function inn(x, y, w) {
        const h = Math.floor(w * 0.57);
        r(x, y - h, w, h, "#71383c");
        r(x + 3, y - h, w - 6, h, "#b45941");
        for (let j = 1; j < h; j += 4) r(x, y - j, w, 1, "#7b3735");
        r(x + w - 11, y - h - 13, 5, 13, ink);
        for (let j = 0; j < w / 2 + 5; j++) {
          r(x - 5 + j, y - h - j, w + 10 - 2 * j, 2, "#21172b");
          r(x - 5 + j, y - h - j, 4, 2, "#824552");
        }
        r(x - 4, y - h, w + 8, 2, "#411f31");
        for (let j = 5; j < w - 5; j += 10) {
          r(x + j - 1, y - h + 4, 8, 10, ink);
          r(x + j, y - h + 5, 6, 8, gold);
          r(x + j + 3, y - h + 5, 1, 8, "#a34a32");
          r(x + j, y - h + 8, 6, 1, "#a34a32");
        }
        r(x + 1, y - 6, w - 2, 2, "#412134");
        for (let i = 0; i < 9; i++)
          r(x + w - 10 + Math.floor(i * 0.7), y - h - 14 - i * 2, 3 + rnd(4), 2, "#f1bb9c55");
      }
      inn(344, 119, 32);
      inn(299, 121, 43);
      inn(41, 122, 37);
      for (let x = 0; x < 420; x++) {
        const y = 117 + Math.floor(10 * Math.sin(x / 35));
        r(x, y, 1, 40, "#11192a");
      }
      for (const x of [0, 18, 33, 90, 120, 278, 382, 404, 417]) tree(x, 149, 48 + rnd(55), "#0d1426");
    });
  }
  function picture(id) {
    const i = Math.floor(id / 2);
    const fur = [
      "#de7438",
      "#986347",
      "#a092b1",
      "#ddd5b9",
      "#eb9593",
      "#7384a4",
      "#bd8335",
      "#efefdf",
      "#8dba62",
      "#ceb899",
      "#984b33",
      "#acb2ab",
      "#ffcf4c",
      "#fcf4da",
      "#b7a08a",
      "#242036",
    ][i];
    return sprite("animal" + i, 32, 46, (r) => {
      r(1, 1, 30, 44, ink);
      r(0, 2, 32, 42, ink);
      r(2, 2, 28, 42, "#d1a063");
      r(2, 2, 28, 41, paper);
      r(4, 4, 24, 36, i === 15 ? "#8066a1" : ["#458478", "#cc7353", "#6482ae", "#bf8753"][i % 4]);
      const paint = (x, y, w, h, c) => {
        r(x - 1, y - 1, w + 2, h + 2, ink);
        r(x, y, w, h, c);
      };
      for (const x of [7, 20]) {
        if ([0, 5, 10, 15].includes(i)) {
          for (let j = 0; j < 7; j++) paint(x + 2 - Math.floor(j / 2), 11 + j, 1 + 2 * Math.floor(j / 2), 1, fur);
        } else if (i === 2) {
          paint(x, 7, 5, 14, fur);
          r(x + 1, 9, 3, 9, "#d69589");
        } else if (i === 14) {
          paint(x, 9, 2, 10, "#794836");
          paint(x - 2, 12, 6, 2, "#794836");
        } else if (![9, 12, 13].includes(i)) paint(x - 1, 13, 7, 7, fur);
      }
      paint(7, 17, 18, 13, fur);
      r(9, 16, 14, 16, fur);
      r(6, 19, 20, 9, fur);
      for (const x of [10, 19]) {
        if (i === 7 || i === 9 || i === 13) r(x - 2, 18, 7, 8, ink);
        if (i === 6) {
          r(x, 16, 2, 3, ink);
          r(x - 3, 24, 6, 1, ink);
        }
        if (i === 3 || i === 11) r(x === 10 ? 5 : 22, 16, 5, 9, i === 3 ? "#f5f2d6" : "#7d9291");
        if (i === 8) paint(x - 1, 13, 5, 6, fur);
        const y = i === 8 ? 14 : 20;
        r(x - 1, y, 5, 5, i === 15 ? gold : paper);
        r(x + 1, y + 1, 2, 4, ink);
        r(x + 1, y + 1, 1, 1, "white");
      }
      r(12, 26, 8, 4, i === 4 ? "#c76169" : i === 15 ? "#41365a" : paper);
      r(14, 25, 4, 2, ink);
      r(15, 27, 2, 2, ink);
      if (i === 4) {
        r(12, 25, 8, 5, "#db6d74");
        r(13, 26, 2, 3, ink);
        r(17, 26, 2, 3, ink);
      }
      if ([9, 12, 13].includes(i)) {
        r(12, 25, 8, 4, "#ec8827");
        r(15, 29, 2, 2, "#efae38");
      }
      if (i === 11) paint(14, 25, 4, 9, fur);
      if (i === 15) {
        r(5, 26, 6, 1, paper);
        r(21, 26, 6, 1, paper);
        r(10, 32, 12, 2, "#e44939");
        r(15, 33, 3, 3, gold);
      }
      if (i === 2 || i === 1) {
        r(14, 29, 4, 3, "white");
        r(16, 29, 1, 3, ink);
      }
      for (let j = 0; j < 4; j++) r(9 + j * 4, 37, 2, 2, i & (1 << j) ? ink : gold);
    });
  }
  window.LiesArt = { valley, title, card, face, hand, fingers, picture };
})();
