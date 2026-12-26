const AEROSENSE_URL = "https://aerosense.me";

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.action !== "return_to_aerosense") return;
  const senderTabId = sender.tab?.id;
  const senderWindowId = sender.tab?.windowId;

  chrome.tabs.query({ windowId: senderWindowId }, (tabs) => {
    const target = tabs.find(
      (t) =>
        t.id !== senderTabId &&
        typeof t.url === "string" &&
        /^https:\/\/([^/]+\.)?aerosense\.me(\/|$)/i.test(t.url),
    );

    if (target && typeof target.id === "number") {
      chrome.tabs.update(target.id, { active: true }, () => {
        if (typeof senderTabId === "number") {
          chrome.tabs.remove(senderTabId);
        }
      });
    } else if (typeof senderTabId === "number") {
      chrome.tabs.update(senderTabId, { url: AEROSENSE_URL });
    }
  });
});
