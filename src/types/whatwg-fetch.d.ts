// whatwg-fetch ships no types. React Native's own fetch (over XMLHttpRequest) is this module's `fetch`; the API client
// uses it for multipart uploads (src/lib/api/config.ts, getUploadFetch).
declare module 'whatwg-fetch' {
  export function fetch(input: string, init?: RequestInit): Promise<Response>;
}
