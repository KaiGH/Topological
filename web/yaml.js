/* Lightweight YAML parser & serializer for ROS .yaml and .tmap files (zero dependencies). */
(function (global) {
  'use strict';

  function stripComment(line) {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "'" && !inDouble) {
        if (inSingle && line[i + 1] === "'") {
          i++;
          continue;
        }
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
        inDouble = !inDouble;
      } else if (ch === '#' && !inSingle && !inDouble) {
        if (i === 0 || /\s/.test(line[i - 1])) {
          return line.slice(0, i);
        }
      }
    }
    return line;
  }

  function splitFlow(str) {
    const items = [];
    let cur = '';
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
        cur += ch;
      } else if (ch === '"' && !inSingle && str[i - 1] !== '\\') {
        inDouble = !inDouble;
        cur += ch;
      } else if (!inSingle && !inDouble) {
        if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth--;
        else if (ch === ',' && depth === 0) {
          items.push(cur.trim());
          cur = '';
          continue;
        }
        cur += ch;
      } else {
        cur += ch;
      }
    }
    if (cur.trim().length > 0) items.push(cur.trim());
    return items;
  }

  function parseScalar(raw) {
    const s = raw.trim();
    if (s === '' || s === 'null' || s === '~') return null;
    if (s === 'true' || s === 'True') return true;
    if (s === 'false' || s === 'False') return false;
    if (s === '[]') return [];
    if (s === '{}') return {};
    if (s.startsWith('[') && s.endsWith(']')) {
      const inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return splitFlow(inner).map(parseScalar);
    }
    if (s.startsWith('{') && s.endsWith('}')) {
      const inner = s.slice(1, -1).trim();
      const obj = {};
      if (!inner) return obj;
      for (const part of splitFlow(inner)) {
        const idx = part.indexOf(':');
        if (idx !== -1) {
          obj[part.slice(0, idx).trim()] = parseScalar(part.slice(idx + 1));
        }
      }
      return obj;
    }
    if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
      return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
    if (/^[+-]?(\d+\.\d*|\.\d+)([eE][+-]?\d+)?$|^[+-]?\d+[eE][+-]?\d+$/.test(s)) {
      return parseFloat(s);
    }
    return s;
  }

  function splitKeyValue(text) {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && text[i - 1] !== '\\') inDouble = !inDouble;
      else if (ch === ':' && !inSingle && !inDouble) {
        if (i + 1 === text.length || /\s/.test(text[i + 1])) {
          return {
            key: text.slice(0, i).trim().replace(/^['"]|['"]$/g, ''),
            val: text.slice(i + 1).trim(),
          };
        }
      }
    }
    return null;
  }

  function preprocess(text) {
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const tokens = [];
    for (const raw of rawLines) {
      const clean = stripComment(raw).replace(/\s+$/, '');
      if (!clean.trim()) continue;
      if (clean.trim() === '---' || clean.trim() === '...') continue;
      const indent = clean.match(/^ */)[0].length;
      tokens.push({ indent, content: clean.slice(indent) });
    }
    return tokens;
  }

  function parseYAML(text) {
    const tokens = preprocess(text);
    if (tokens.length === 0) return null;
    let pos = 0;

    function parseBlock(minIndent) {
      if (pos >= tokens.length) return null;
      const tok = tokens[pos];
      if (tok.indent < minIndent) return null;
      if (tok.content.startsWith('- ') || tok.content === '-') {
        return parseSequence(tok.indent);
      }
      if (splitKeyValue(tok.content)) {
        return parseMapping(tok.indent);
      }
      pos++;
      return parseScalar(tok.content);
    }

    function parseSequence(seqIndent) {
      const arr = [];
      while (pos < tokens.length) {
        const tok = tokens[pos];
        if (tok.indent < seqIndent) break;
        if (tok.indent !== seqIndent || (!tok.content.startsWith('- ') && tok.content !== '-')) break;

        const rest = tok.content === '-' ? '' : tok.content.slice(2);
        const itemIndent = seqIndent + 2;
        pos++;

        if (rest === '') {
          if (pos < tokens.length && tokens[pos].indent > seqIndent) {
            arr.push(parseBlock(tokens[pos].indent));
          } else {
            arr.push(null);
          }
        } else {
          const kv = splitKeyValue(rest);
          if (kv) {
            const obj = {};
            if (kv.val === '') {
              if (pos < tokens.length && tokens[pos].indent >= itemIndent) {
                obj[kv.key] = parseBlock(tokens[pos].indent);
              } else {
                obj[kv.key] = null;
              }
            } else {
              obj[kv.key] = parseScalar(kv.val);
            }
            while (pos < tokens.length && tokens[pos].indent >= itemIndent) {
              if (tokens[pos].indent !== itemIndent) break;
              const nextKv = splitKeyValue(tokens[pos].content);
              if (!nextKv) break;
              pos++;
              if (nextKv.val === '') {
                if (pos < tokens.length && tokens[pos].indent > itemIndent) {
                  obj[nextKv.key] = parseBlock(tokens[pos].indent);
                } else {
                  obj[nextKv.key] = null;
                }
              } else {
                obj[nextKv.key] = parseScalar(nextKv.val);
              }
            }
            arr.push(obj);
          } else {
            arr.push(parseScalar(rest));
          }
        }
      }
      return arr;
    }

    function parseMapping(mapIndent) {
      const obj = {};
      while (pos < tokens.length) {
        const tok = tokens[pos];
        if (tok.indent < mapIndent) break;
        if (tok.indent !== mapIndent) break;
        const kv = splitKeyValue(tok.content);
        if (!kv) break;
        pos++;
        if (kv.val === '') {
          if (pos < tokens.length && tokens[pos].indent > mapIndent) {
            obj[kv.key] = parseBlock(tokens[pos].indent);
          } else if (
            pos < tokens.length &&
            tokens[pos].indent === mapIndent &&
            (tokens[pos].content.startsWith('- ') || tokens[pos].content === '-')
          ) {
            obj[kv.key] = parseSequence(mapIndent);
          } else {
            obj[kv.key] = null;
          }
        } else {
          obj[kv.key] = parseScalar(kv.val);
        }
      }
      return obj;
    }

    return parseBlock(tokens[0].indent);
  }

  function formatScalar(val) {
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    if (typeof val === 'number') {
      if (Number.isInteger(val)) return String(val);
      return String(val);
    }
    const s = String(val);
    if (s === '') return "''";
    if (
      /[:#\[\]{},&*!|>'"%@`]/.test(s) ||
      /^\s|\s$/.test(s) ||
      s === 'true' ||
      s === 'false' ||
      s === 'null' ||
      s === '~' ||
      /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)
    ) {
      return "'" + s.replace(/'/g, "''") + "'";
    }
    return s;
  }

  function dumpYAML(value, indent = 0) {
    const pad = ' '.repeat(indent);
    if (Array.isArray(value)) {
      if (value.length === 0) return '[]';
      const lines = [];
      for (const item of value) {
        if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
          const keys = Object.keys(item).sort();
          if (keys.length === 0) {
            lines.push(`${pad}- {}`);
            continue;
          }
          keys.forEach((k, idx) => {
            const v = item[k];
            const prefix = idx === 0 ? `${pad}- ` : `${pad}  `;
            if (Array.isArray(v)) {
              if (v.length === 0) lines.push(`${prefix}${k}: []`);
              else {
                lines.push(`${prefix}${k}:`);
                lines.push(dumpYAML(v, indent + 2));
              }
            } else if (v !== null && typeof v === 'object') {
              if (Object.keys(v).length === 0) lines.push(`${prefix}${k}: {}`);
              else {
                lines.push(`${prefix}${k}:`);
                lines.push(dumpYAML(v, indent + 4));
              }
            } else {
              lines.push(`${prefix}${k}: ${formatScalar(v)}`);
            }
          });
        } else {
          lines.push(`${pad}- ${formatScalar(item)}`);
        }
      }
      return lines.join('\n');
    }
    if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value).sort();
      if (keys.length === 0) return '{}';
      const lines = [];
      for (const k of keys) {
        const v = value[k];
        if (Array.isArray(v)) {
          if (v.length === 0) lines.push(`${pad}${k}: []`);
          else {
            lines.push(`${pad}${k}:`);
            lines.push(dumpYAML(v, indent));
          }
        } else if (v !== null && typeof v === 'object') {
          if (Object.keys(v).length === 0) lines.push(`${pad}${k}: {}`);
          else {
            lines.push(`${pad}${k}:`);
            lines.push(dumpYAML(v, indent + 2));
          }
        } else {
          lines.push(`${pad}${k}: ${formatScalar(v)}`);
        }
      }
      return lines.join('\n');
    }
    return formatScalar(value);
  }

  global.SimpleYAML = { parse: parseYAML, dump: dumpYAML };
})(typeof window !== 'undefined' ? window : globalThis);
