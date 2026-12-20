import artwork from "../../../../aerobot/display/screen/face.svg?raw";
import styles from "../../../../aerobot/display/screen/screen.css?raw";
import expression from "../../../../aerobot/display/screen/expression.js?raw";
import timeline from "../../../../aerobot/display/screen/timeline.js?raw";
import runtime from "../../../../aerobot/display/screen/screen.js?raw";
import document from "../../../../aerobot/display/screen/index.html?raw";

export function robotFaceDocument(parentOrigin = "") {
  const expressions = expression.replace(/^export /gm, "");
  const screen = runtime.replace(/^import [^\n]+\r?\n/gm, "");
  const safeStyles = styles.replace(/<\/style/gi, "<\\/style");
  const targetOrigin = JSON.stringify(parentOrigin || "*");
  const script = [
    "window.aerobotRemote = true;",
    `const aerobotParentOrigin = ${targetOrigin};`,
    "window.addEventListener('dblclick', () => window.parent.postMessage({type:'aerobot-settings'}, aerobotParentOrigin));",
    "window.addEventListener('message', (event) => { if (event.source !== window.parent) return; if (aerobotParentOrigin !== '*' && event.origin !== aerobotParentOrigin && event.origin !== 'null') return; const msg = event.data; if (!msg || typeof msg !== 'object') return; if (msg.type === 'aerobot-receive') window.aerobotDisplay?.receive(msg.payload); if (msg.type === 'aerobot-unlock') void window.aerobotDisplay?.unlockAudio?.(); });",
    `window.aerobotArtwork = ${JSON.stringify(artwork)};`,
    expressions,
    timeline.replace(/^export /gm, ""),
    screen,
  ]
    .join("\n")
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<!--/g, "<\\!--");
  return document
    .replace(/<link rel="stylesheet" href="\.\/screen\.css"\s*\/?>/, () => `<style>${safeStyles}</style>`)
    .replace(
      '<script type="module" src="./screen.js"></script>',
      () => `<script type="module">${script}</script>`,
    );
}
