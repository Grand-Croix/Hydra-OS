# Radar geocoding plugin

Adds Radar address autocomplete and timezone lookup to Hydra OS's zone address forms. The plugin proxies Radar requests through the API service, so the Radar secret key is never exposed to the browser.

## Configuration

Create a Radar project, then set its server-side secret key:

```dotenv
RADAR_SECRET_KEY=prj_live_sk_your-secret-key
```

The plugin is enabled when its settings are valid, so it turns on when the key is non-empty. Set `HYDRAOS_PLUGIN_RADAR_GEOCODING_ENABLED=false` to keep it off. `RADAR_API_URL` can override the default `https://api.radar.io` endpoint for local testing.

The plugin provides the `hydraos/geocoder/v1` contract. When another enabled plugin provides it too, the hub fails boot until the operator file picks one: `"bind": { "hydraos/geocoder/v1": "radar-geocoding" }`.

## API usage

The browser sends only the typed address to the hub's geocoding routes. The plugin provides `hydraos/geocoder/v1`, so the hub calls its Radar autocomplete endpoint (`/v1/search/autocomplete`) for suggestions, and its forward geocode endpoint (`/v1/geocode/forward`) for the timezone of the picked address.
