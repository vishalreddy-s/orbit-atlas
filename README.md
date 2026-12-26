# Orbit Atlas

A deployable satellite overpass dashboard for a selected ground coordinate. The interface includes an interactive map, live feed status, sensor catalog, predicted pass timeline, pass details, ground tracks, estimated gaps, high-alert banners and CSV export.

## Run locally

Use Node.js 22.12 or newer.

```bash
npm ci
npm test
npm start
```

Open http://localhost:3000. Set a latitude and longitude, choose a 6–48 hour window and select **Update target**. Clicking the map also changes the target. Select **Track** on a pass to inspect its ground track, rise, peak, set, range, azimuth and screening details. Auto refresh runs every 60 seconds while the page is open.

## Deploy

A Dockerfile and Compose configuration are included.

```bash
docker compose up --build -d
```

Open port 3000 on the host. For a managed container service, deploy the Dockerfile and use the service's assigned port through the `PORT` environment variable. The health endpoint is `/health`. A Node hosting service can use `npm ci` as its install command and `npm start` as its start command. The server needs outbound HTTPS access to SatNOGS, CelesTrak, NASA GIBS and MET Norway. Browsers need access to the configured map provider.

No deployment has been performed. Hosting costs and service configuration depend on your provider.

## Google Maps and Street View

The dashboard supports the Google Maps JavaScript API and its Street View service. Set a Google Maps browser API key in the server environment. Enable the Maps JavaScript API for the associated Google Cloud project and configure billing as required by Google. Street View imagery is available only where Google has coverage and is not live imagery.

```bash
export GOOGLE_MAPS_API_KEY="YOUR_BROWSER_API_KEY"
export GOOGLE_MAPS_MAP_ID="YOUR_MAP_ID"
npm start
```

For Docker Compose, export the same variables before running `docker compose up --build -d`. The browser receives the Maps key to load the API. Use a browser key intended for this application. A production map ID is needed for advanced markers. The default `DEMO_MAP_ID` is for testing.

With a configured key, the map uses Google Maps and the **Street View** button opens the nearest available panorama within 1 km of the selected target. Without a key, the existing Leaflet map remains available and the Street View button explains the setup. Street View may be unavailable in some locations. The satellite/street layer toggle, target selection and predicted ground tracks work with either map.

Google documentation

- [Load the Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/load-maps-js-api)
- [Street View service](https://developers.google.com/maps/documentation/javascript/streetview)
- [Advanced markers and map IDs](https://developers.google.com/maps/documentation/javascript/advanced-markers/start)

## Data and model freshness

- [SatNOGS DB](https://db.satnogs.org/api/schema/docs/) supplies two-line orbital elements and [CelesTrak GP](https://celestrak.org/NORAD/documentation/gp-data-formats.php) supplies JSON elements for resource, radar and station groups. The app merges records by NORAD ID and selects the newest epoch, retaining radar classification from the CelesTrak radar group. It excludes elements older than 14 days on refresh. Feed statuses and individual record sources are displayed. SatNOGS data is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) supplies dated VIIRS true-color map tiles in Data sources. The preview uses the layer's advertised latest date and allows earlier dates. Coverage and availability vary. Imagery is separate from pass predictions and may be delayed.
- [Space-Track](https://www.space-track.org/documentation) is not connected. Its user agreement requires prior express approval for transfer of data or analysis to another entity. Obtain approval for the intended public distribution before integrating it.
- If both orbital feeds are unavailable at startup, the app uses the bundled CelesTrak snapshot in `data/` and displays **Snapshot**. Element epochs are shown in the catalog and pass details. Snapshot data can become inaccurate. If a later refresh fails, the last successfully fetched data remains in memory and the status changes to Snapshot.
- [MET Norway](https://api.met.no/weatherapi/locationforecast/2.0/documentation) supplies hourly cloud-cover forecasts using its default forecast model selection. Responses are cached for at least three hours and respect the provider’s expiry headers. Weather data © MET Norway, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cloud values are formatted for display. Missing forecasts are labeled unknown.
- [Satellite.js](https://github.com/shashwatak/satellite-js) provides SGP4/SDP4 propagation. Dependencies are locked for reproducible builds. Weekly Dependabot configuration is included for repositories with Dependabot enabled. Review and test dependency updates before deploying them.

## Calculation details and limits

The app samples elevation at 60-second intervals, refines threshold crossings and peaks, and reports passes above 10° elevation. Passes already underway or extending beyond the selected window are clipped. Very brief grazing passes can be missed. Ground tracks are sampled estimates.

The sensor screen is an illustrative heuristic. Optical passes are screened using a 30° maximum off-nadir angle at peak, positive target solar elevation and cloud cover below 70%. SAR passes are screened for a sampled off-nadir angle between 20° and 50°. The spherical-Earth angle calculation and these generic bounds are approximations. SAR screening does not establish look direction, tasking or instrument availability. Optical weather is evaluated at peak time. Screening is not a guarantee of image collection.

The timeline shows geometric pass starts in 48 intervals per sensor family. Gaps refer to the modeled geometric passes, with a five-minute minimum for display. They cannot establish that an area is unobserved. Public catalogs do not include every object, and sensor status, pointing, tasking and actual observations are unavailable. This app performs no physical detection and has no RF hardware integration.

## Estimated gaps and high alerts

The monitor shows the next gap of at least five minutes in the screened pass intervals. Potential and weather-unknown passes block a gap. Cataloged objects without an assigned sensor family also block gaps. Screening is approximate and can miss imaging opportunities, so a gap cannot establish that a location is unobserved or cannot be captured.

A HIGH banner appears when a cataloged object with an unclassified sensor is above the 10° threshold now or is predicted to cross it within 15 minutes. This indicates uncertainty in the catalog classification. It does not identify an unexpected physical detection. Public orbital feeds cannot detect satellites absent from the feed. The banner updates while the dashboard is open.

## Privacy

Target coordinates are sent to MET Norway to request the forecast. Map requests reveal the viewed area to Google when configured, or to Esri or CARTO and their data providers in fallback mode. No account or database is required. The app does not persist target coordinates itself.

## Project layout

- `server.js` serves the dashboard and data endpoints.
- `src/orbits.js` contains propagation, pass finding and screening.
- `src/catalog.js` contains sensor classification.
- `public/` contains the responsive interface.
- `data/` contains public fallback elements and download metadata.
- `test/` contains automated orbital and screening tests.

## API

`GET /api/dashboard?lat=28.6139&lon=77.209&hours=24` returns the current catalog, predicted passes, geometric gaps, screened estimated gaps, unclassified-pass alerts, weather and feed status. Supported windows are 6, 12, 24 and 48 hours.

`GET /api/track?id=39084&start=...&end=...` returns sampled sub-satellite coordinates. Start and end are Unix milliseconds, with a maximum interval of 48 hours.

## Public mission references

- [ESA Sentinel missions](https://www.esa.int/Applications/Observing_the_Earth/Copernicus)
- [USGS Landsat 8](https://www.usgs.gov/landsat-missions/landsat-8) and [Landsat 9](https://www.usgs.gov/landsat-missions/landsat-9)
- [ISRO EOS-04 mission](https://www.isro.gov.in/mission_PSLV_C52.html)
- [CelesTrak radar group](https://celestrak.org/Norad/elements/table.php?GROUP=sar&FORMAT=json)
