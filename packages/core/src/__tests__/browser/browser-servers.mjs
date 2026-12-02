// Reserve distinct ports for the two runners so the usual demo can use 3000.
export const galleryPort = Number(process.env.LAYOUT_GALLERY_PORT ?? 3100);
export const symbolSearchPort = Number(process.env.SYMBOL_SEARCH_PORT ?? 3102);
export const galleryUrl = `http://localhost:${galleryPort}`;
export const symbolSearchUrl = `http://localhost:${symbolSearchPort}`;
