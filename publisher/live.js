// Only reload on the vessel picker. Preserve an active voyage.
const revision = document.querySelector('meta[name="revision"]');
const stream = new EventSource('/events');
stream.onmessage = ({data}) => {
  // Older publishers send a bare revision during a rolling upgrade.
  const {sha,patch} = data.startsWith('{') ? JSON.parse(data) : {sha:data};
  if (sha === revision.content) {
    for (const [id,text] of patch?.buttons || []) {
      const button = document.getElementById(id);
      if (button) button.dataset.sourceLabel = text;
    }
    return;
  }
  if (patch && patch.shape === revision.dataset.shape) {
    const style = document.querySelector('head > style');
    if (style && patch.buttons.every(([id])=>document.getElementById(id))) {
      if (style.textContent !== patch.css) style.textContent = patch.css;
      for (const [id,text] of patch.buttons) {
        const button = document.getElementById(id);
        if (button.dataset.sourceLabel !== text) button.textContent = text;
        button.dataset.sourceLabel = text;
      }
      revision.content = sha;
      return;
    }
  }
  stream.close();
  if (document.getElementById('intro')?.getClientRects().length &&
      !document.querySelector('.overlay:not(#intro)[style*="flex"]')) {
    location.reload();
    return;
  }
  const button = document.createElement('button');
  button.textContent = 'Update ready · Reload';
  button.style.cssText = 'position:fixed;top:90px;right:14px;z-index:60;padding:8px';
  button.onclick = () => location.reload();
  document.body.append(button);
};
