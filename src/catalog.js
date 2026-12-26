/* Curated sensor families, based on public mission descriptions.
   Classification does not establish tasking or current sensor health. */
const opticalIds = new Set([
  28649,32060,32783,35946,36795,38012,39019,39084,40115,40697,
  41599,41948,42063,42767,43111,44804,48268,49070,49260,60989,
  38755,40053,39418,40072,41601,41771,41772,41773,41774,42987,42988,42989,42990,42991,42992
]);

function classify(record) {
  const id=Number(record.NORAD_CAT_ID);
  return record._group==='sar' ? 'SAR' : opticalIds.has(id) ? 'Optical' : 'Unclassified';
}
module.exports={classify};
