export const apiOrigin = document.querySelector('meta[name="banner-api-origin"]')?.content || '';

export async function api(path, options, responseType = 'json') {
  const response = await fetch(apiOrigin + '/api' + path, {
    ...options,
    credentials: apiOrigin ? 'omit' : 'same-origin',
  });
  if (response.ok && responseType === 'blob') return response.blob();
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'The request could not be completed. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export const jsonRequest = (method, data) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});
