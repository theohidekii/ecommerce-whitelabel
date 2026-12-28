/** Para onde ir depois de entrar: o produto de onde a pessoa veio, ou a conta. Nunca um endereço de fora. */
export const afterLogin = (productSlug: string) =>
  /^[a-z0-9-]{1,200}$/.test(productSlug) ? `/produto/${productSlug}` : "/conta";
