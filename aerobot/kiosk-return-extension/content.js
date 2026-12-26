(() => {
  if (window.top !== window.self) return;
  if (document.getElementById("aerosense-kiosk-return-host")) return;

  const host = document.createElement("div");
  host.id = "aerosense-kiosk-return-host";
  host.style.cssText = "position:fixed;top:18px;left:18px;z-index:2147483647;";

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      height: 50px;
      padding: 0 22px;
      border-radius: 999px;
      border: 2px solid rgba(255, 255, 255, 0.9);
      background: #0868dc;
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
      box-shadow: 0 12px 30px rgba(11, 35, 66, 0.32);
      cursor: pointer;
      touch-action: manipulation;
      user-select: none;
      transition: transform 120ms ease, background-color 120ms ease;
    }
    .btn:active {
      transform: scale(0.96);
      background: #064ea8;
    }
  `;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn";
  btn.textContent = "← Kembali ke AEROSENSE";
  btn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "return_to_aerosense" });
  });

  shadow.append(style, btn);
  document.documentElement.appendChild(host);
})();
