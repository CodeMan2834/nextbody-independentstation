// Set only by the loopback-only trial server. This is a view nonce, not the login cookie.
export const trialView =
  typeof document === 'undefined'
    ? ''
    : document.querySelector<HTMLMetaElement>('meta[name="crm-trial"]')?.content || '';
export const trialHeaders = (): Record<string, string> => (trialView ? { 'X-Trial-View': trialView } : {});
export async function leaveTrial() {
  const response = await fetch('/api/crm?logout=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...trialHeaders() },
  });
  if (response.ok || response.status === 401) location.replace('/');
  else throw new Error('请重新退出。');
}
