import path from 'path';

export default function multiReplacePlugin(rules) {
  return {
    name: 'vite-plugin-multi-replace',
    enforce: 'pre',

    // Sólo filtramos para .js y .css (ahorra tiempo de parseo)
    transform(code, id) {
      if (!id.match(/\\.(js|css)$/)) return;

      let out = code;
      for (const { match } of rules) {
        out = out.replace(new RegExp(match.find, 'g'), match.replace);
      }
      return out === code ? null : { code: out, map: null };
    },

    // HTML: each rule only in the files it lists (banner/footer keep the Grails ::tokens::)
    transformIndexHtml(html, ctx) {
      const file = (ctx && ctx.filename) || '';
      return rules.reduce(
        (acc, { files, match }) =>
          !files || files.some(re => re.test(file))
            ? acc.replace(new RegExp(match.find, 'g'), match.replace)
            : acc,
        html
      );
    }
  };
}
