// Indikator status koneksi: ONLINE / CONNECTING / DISCONNECTED / RECONNECTING + ping.
export const netPillMarkup = '<div class="net-pill" data-status="DISCONNECTED"><i></i><b>DISCONNECTED</b><span></span></div>';

export function renderNetPill(element, status, ping) {
  element.dataset.status = status;
  element.querySelector('b').textContent = status;
  element.querySelector('span').textContent = status === 'ONLINE' && ping !== null ? `${ping} ms` : '';
}
