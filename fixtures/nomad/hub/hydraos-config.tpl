{{- /*
  Renders the `config` item of the Nomad Variable at NOMAD_META_hydraos_config_var_path.
  Renders nothing when that Variable does not exist.
*/ -}}
{{- $path := env "NOMAD_META_hydraos_config_var_path" -}}
{{- if nomadVarExists $path -}}
{{- with nomadVar $path }}{{ .config }}{{ end -}}
{{- end -}}
