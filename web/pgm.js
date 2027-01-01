/* Minimal PGM (P2 ASCII / P5 binary) parser returning an offscreen canvas. */
(function (global) {
  'use strict';

  function parsePGM(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let offset = 0;

    function isWhitespace(b) {
      return b === 9 || b === 10 || b === 11 || b === 12 || b === 13 || b === 32;
    }

    function readToken() {
      while (offset < bytes.length) {
        const b = bytes[offset];
        if (isWhitespace(b)) {
          offset++;
        } else if (b === 35) { // '#'
          while (offset < bytes.length && bytes[offset] !== 10) offset++;
        } else {
          break;
        }
      }
      let token = '';
      while (offset < bytes.length && !isWhitespace(bytes[offset]) && bytes[offset] !== 35) {
        token += String.fromCharCode(bytes[offset]);
        offset++;
      }
      return token;
    }

    const magic = readToken();
    if (magic !== 'P5' && magic !== 'P2') {
      throw new Error(`Unsupported PGM format "${magic}". Expected P5 (binary) or P2 (ASCII).`);
    }

    const width = parseInt(readToken(), 10);
    const height = parseInt(readToken(), 10);
    const maxVal = parseInt(readToken(), 10);

    if (!width || !height || !maxVal || width <= 0 || height <= 0) {
      throw new Error('Invalid PGM header dimensions or max value.');
    }

    // Consume single whitespace byte after maxVal for P5
    if (magic === 'P5' && offset < bytes.length && isWhitespace(bytes[offset])) {
      offset++;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(width, height);
    const rgba = imgData.data;
    const total = width * height;
    const scale = 255 / maxVal;

    if (magic === 'P5') {
      if (maxVal < 256) {
        for (let i = 0; i < total; i++) {
          const v = Math.round((bytes[offset + i] || 0) * scale);
          const p = i * 4;
          rgba[p] = v;
          rgba[p + 1] = v;
          rgba[p + 2] = v;
          rgba[p + 3] = 255;
        }
      } else {
        for (let i = 0; i < total; i++) {
          const idx = offset + i * 2;
          const raw = ((bytes[idx] || 0) << 8) | (bytes[idx + 1] || 0);
          const v = Math.round(raw * scale);
          const p = i * 4;
          rgba[p] = v;
          rgba[p + 1] = v;
          rgba[p + 2] = v;
          rgba[p + 3] = 255;
        }
      }
    } else {
      for (let i = 0; i < total; i++) {
        const tok = readToken();
        const v = Math.round((parseInt(tok, 10) || 0) * scale);
        const p = i * 4;
        rgba[p] = v;
        rgba[p + 1] = v;
        rgba[p + 2] = v;
        rgba[p + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { canvas, width, height };
  }

  global.PGMParser = { parse: parsePGM };
})(typeof window !== 'undefined' ? window : globalThis);
