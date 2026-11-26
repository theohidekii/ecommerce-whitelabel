/** Permite trocar o `fetch` nos testes. */
export type Send = (request: Request) => Promise<Response>;

export const send: Send = (request) => fetch(request);
