{{- /*
  Sets HYDRAOS_CONFIG only when the operator stored a file: the hub fails boot on a path that does not exist.
*/ -}}
{{- if nomadVarExists (env "NOMAD_META_hydraos_config_var_path") }}
HYDRAOS_CONFIG=/secrets/hydraos.config.json
{{- end }}
