{{- /*
  Renders the bridge env verbatim from the Nomad Variable at
  NOMAD_META_env_var_path, deriving REDIS_PREFIX from BROKKR_ZONE_ID.
  A missing or empty BROKKR_ZONE_ID fails the render instead of a blank REDIS_PREFIX;
  It tests .Value: a missing key renders as a zero item struct, which is truthy.
*/ -}}
{{- with nomadVar (env "NOMAD_META_env_var_path") -}}
{{- range $k, $v := . }}
{{ $k }}={{ $v }}
{{- end }}
{{ if not .BROKKR_ZONE_ID.Value }}{{ sprig_fail "BROKKR_ZONE_ID is required in the Nomad Variable at NOMAD_META_env_var_path - see bridge.env.example" }}{{ end -}}
REDIS_PREFIX={{ .BROKKR_ZONE_ID }}
{{- end -}}
