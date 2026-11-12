// Journal message markers the agent runtime logs verbatim and operators (and the served
// installer script) grep for. Renaming one changes the agent's public journal contract.
export const LOG_MARKER_SESSION_ACCEPTED = 'gRPC session accepted';
export const LOG_MARKER_WORK_RECEIVED = 'work received';
export const LOG_MARKER_WORK_COMPLETE = 'work complete';
export const LOG_MARKER_OPERATION_FAILED = 'operation failed';
// Non-result lines a journal follower needs to classify results correctly: a hub-requested
// cancel, a capacity refusal, and a handler whose output failed schema validation.
export const LOG_MARKER_CANCEL_WORK = 'cancel_work: aborting in-flight dispatch';
export const LOG_MARKER_DISPATCH_THROTTLED = 'dispatch concurrency cap reached; throttling work';
export const LOG_MARKER_INVALID_OUTPUT = 'handler returned invalid output';
