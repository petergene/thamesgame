// Only reload on the vessel picker. Preserve an active voyage.
const revision = document.querySelector('meta[name="revision"]').content;
const stream = new EventSource('/events');
stream.onmessage = ({data}) => {
  if (data === revision) return;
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
