/** The one place the functions read the system clock (spec 7.2, 18.3): whole seconds since 1970. */
export const nowSeconds = (): number => Math.floor(Date.now() / 1000);
