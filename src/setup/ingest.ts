/** Kickin osoite ja avain yhdeksi osoitteeksi, kuten IRL Pro sen haluaa. null = jokin on väärin. */
export function ingest(url: string, key: string) {
  const u = url.trim().replace(/\/+$/, ''), k = key.trim();
  if (!/^rtmps?:\/\/[\w.-]+(:\d+)?(\/[\w-]+)?$/i.test(u) || !/^[\w-]{8,}$/.test(k)) return null;
  // Kick ei aina näytä osoitteen loppua, mutta se on pakollinen.
  return `${/^\w+:\/\/[^/]+\//.test(u) ? u : `${u}/app`}/${k}`;
}
