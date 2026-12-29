export interface SearchHttpRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface SearchHttpResponse {
  status: number;
  body: string;
}

/** Lança erro só quando não houve resposta (rede ou tempo esgotado). */
export type SearchHttp = (url: string, request?: SearchHttpRequest) => Promise<SearchHttpResponse>;

const TIMEOUT_MS = 10_000;

export const fetchSearchHttp: SearchHttp = async (url, request = {}) => {
  const response = await fetch(url, { ...request, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: response.status, body: await response.text() };
};
