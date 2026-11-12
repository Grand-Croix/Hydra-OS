/** The devenv `processes` verbs other than `down` fail under the process-compose manager, so the
 *  socket client is the one way to bounce a single process. devenv/README.md quotes this string. */
export const LAB_RESTART_COMMAND = 'process-compose -U -u "$PC_SOCKET_PATH" process restart lab';
