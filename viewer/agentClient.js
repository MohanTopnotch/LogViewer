/**
 * Error thrown when communicating with a Log Agent fails or returns an error status.
 */
export class AgentRequestError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {string} code
   */
  constructor(message, statusCode = 502, code = 'AGENT_UNREACHABLE') {
    super(message);
    this.name = 'AgentRequestError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Formats a clear user-facing error when a Log Agent cannot be reached.
 * @param {object} app
 * @param {unknown} err
 * @returns {AgentRequestError}
 */
function toUnreachableError(app, err) {
  const cause = err && typeof err === 'object' && 'cause' in err ? err.cause : err;
  const code = cause && typeof cause === 'object' ? cause.code : undefined;

  if (err && typeof err === 'object' && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return new AgentRequestError(
      `Log Agent for "${app.name}" (${app.agentUrl}) timed out. Please verify the agent service is running and network connectivity is available.`,
      504,
      'AGENT_TIMEOUT'
    );
  }

  let reason = 'Connection failed';
  if (code === 'ECONNREFUSED') reason = 'Connection refused (agent service may be stopped)';
  else if (code === 'ENOTFOUND') reason = 'Host not found (check agentUrl hostname)';
  else if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') reason = 'Host/network unreachable';
  else if (code === 'ECONNRESET') reason = 'Connection reset by agent';
  else if (err instanceof Error && err.message) reason = err.message;

  return new AgentRequestError(
    `Unable to reach Log Agent for "${app.name}" at ${app.agentUrl}: ${reason}.`,
    502,
    'AGENT_UNREACHABLE'
  );
}

/**
 * Calls a Log Agent JSON endpoint and returns the parsed payload.
 * @param {object} app
 * @param {string} agentPath
 * @param {number} [timeoutMs=8000]
 * @returns {Promise<any>}
 */
export async function fetchFromAgent(app, agentPath, timeoutMs = 8000) {
  const targetUrl = `${app.agentUrl}${agentPath}`;
  let response;
  try {
    response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${app.apiToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw toUnreachableError(app, err);
  }

  let body = null;
  const text = await response.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      const detail = body?.message || 'Invalid API token or access denied';
      throw new AgentRequestError(
        `Log Agent for "${app.name}" rejected the request (${response.status}): ${detail}.`,
        response.status === 401 ? 502 : response.status,
        body?.error || 'AGENT_AUTH_ERROR'
      );
    }
    if (response.status === 404) {
      throw new AgentRequestError(
        body?.message || `Resource not found on Log Agent for "${app.name}".`,
        404,
        body?.error || 'NOT_FOUND'
      );
    }
    throw new AgentRequestError(
      body?.message || `Log Agent for "${app.name}" returned HTTP ${response.status}.`,
      502,
      body?.error || 'AGENT_ERROR'
    );
  }

  return body;
}

/**
 * Opens a raw response stream from the Log Agent for file download.
 * @param {object} app
 * @param {string} agentPath
 * @param {number} [timeoutMs=30000]
 * @returns {Promise<Response>}
 */
export async function fetchStreamFromAgent(app, agentPath, timeoutMs = 30000) {
  const targetUrl = `${app.agentUrl}${agentPath}`;
  let response;
  try {
    response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${app.apiToken}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw toUnreachableError(app, err);
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const json = await response.json();
      if (json?.message) detail = json.message;
    } catch {
      // ignore non-json error body
    }
    throw new AgentRequestError(
      `Failed to download file from Log Agent for "${app.name}": ${detail}`,
      response.status === 404 || response.status === 403 ? response.status : 502,
      'AGENT_DOWNLOAD_ERROR'
    );
  }

  return response;
}

