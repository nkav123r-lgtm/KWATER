/*
 * K-apt 좌표 변환: K-apt 공개 화면의 proj4 정의(TM_중부, Bessel + towgs84) → WGS84 경위도
 * 출처 정의(사이트 스크립트 knew_map.js):
 *   '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43'
 */
const proj4 = require("proj4");
const TM_CENTRAL = "+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43";
const WGS84 = "+proj=longlat +ellps=WGS84 +datum=WGS84 +no_defs";
function toWgs84(x, y) {
  const v = proj4(TM_CENTRAL, WGS84, [x, y]);
  return { lon: +v[0].toFixed(6), lat: +v[1].toFixed(6) };
}
module.exports = { toWgs84 };
if (require.main === module) {
  console.log(toWgs84(206587.71, 443561.235));
}
