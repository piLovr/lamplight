// The small part of YAML a widget file needs: nested keys, lists with "- ", { a: b } on one line, and plain values.
type Value = string | number | boolean | Value[] | { [key: string]: Value };

function plain(text: string): Value {
  const s = text.trim();
  const inline = /^\{(.*)\}$/.exec(s);
  if (inline) {
    return Object.fromEntries(inline[1]!.split(',').filter((x) => x.trim()).map((pair) => {
      const at = pair.indexOf(':');
      if (at < 0) throw new Error(`not understood: ${s.slice(0, 60)}`);
      return [pair.slice(0, at).trim(), plain(pair.slice(at + 1))];
    }));
  }
  const quoted = /^(["'])(.*)\1$/.exec(s);
  if (quoted) return quoted[2]!;
  if (s === 'true' || s === 'false') return s === 'true';
  return s !== '' && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
}

export function read(source: string): Record<string, any> {
  const lines = source.split('\n')
    .map((raw) => raw.replace(/(^|\s)#.*$/, '').replace(/\t/g, '  ').trimEnd())
    .filter((l) => l.trim() && l.trim() !== '---')
    .map((l) => ({ depth: l.length - l.trimStart().length, text: l.trim() }));
  let at = 0;

  const block = (depth: number): Value => {
    if (lines[at]!.text.startsWith('- ') || lines[at]!.text === '-') {
      const list: Value[] = [];
      while (at < lines.length && lines[at]!.depth === depth && /^-( |$)/.test(lines[at]!.text)) {
        const line = lines[at]!;
        const rest = line.text.slice(1).trimStart();
        if (rest && !/^[\w-]+:( |$)/.test(rest)) {
          list.push(plain(rest));
          at++;
        } else {
          // "- name: x" opens a block whose keys stand where "name" stands.
          line.depth += line.text.length - rest.length;
          line.text = rest;
          if (!rest) at++;
          list.push(block(rest ? line.depth : lines[at]?.depth ?? 0));
        }
      }
      return list;
    }
    const map: Record<string, Value> = {};
    while (at < lines.length && lines[at]!.depth === depth) {
      const match = /^([^:{}]+):(?: (.*))?$/.exec(lines[at]!.text);
      if (!match) throw new Error(`not understood: ${lines[at]!.text.slice(0, 60)}`);
      at++;
      const next = lines[at];
      const nested = next && (next.depth > depth || (next.depth === depth && /^-( |$)/.test(next.text)));
      map[match[1]!.trim()] = match[2]?.trim() ? plain(match[2]) : nested ? block(next.depth) : '';
    }
    return map;
  };

  if (!lines.length) return {};
  const result = block(lines[0]!.depth);
  if (at < lines.length) throw new Error(`not understood: ${lines[at]!.text.slice(0, 60)}`);
  if (Array.isArray(result) || typeof result !== 'object') throw new Error('not a widget file');
  return result;
}
