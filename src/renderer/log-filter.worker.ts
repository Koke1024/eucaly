// A pathological expression must never block terminal input or the UI thread.
self.onmessage = ({ data }) => {
  try {
    const options = data.sensitive ? 'u' : 'iu';
    const include = new RegExp(data.query, options);
    const exclude = data.exclude ? new RegExp(data.exclude, options) : undefined;
    const result = data.items.filter(([_, text, name]: [number,string,string]) => {
      const full = name + ' ' + text;
      return (include.test(text) || include.test(full)) && !(exclude?.test(text) || exclude?.test(full));
    }).map(([id]: [number,string,string]) => id);
    self.postMessage(result);
  } catch { self.postMessage(null); }
};
export {};
