import { PAGE_HTML } from "./page.generated.ts";
export const renderPage = (origin: string) => PAGE_HTML.replaceAll("__ORIGIN__", origin);
