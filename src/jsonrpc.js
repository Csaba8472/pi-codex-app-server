export const JsonRpcErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
};

export class JsonRpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export function success(id, result) {
  return { id, result };
}

export function failure(id, error) {
  if (error instanceof JsonRpcError) {
    const body = { code: error.code, message: error.message };
    if (error.data !== undefined) body.data = error.data;
    return { id, error: body };
  }
  return {
    id,
    error: {
      code: JsonRpcErrorCode.InternalError,
      message: error instanceof Error ? error.message : String(error),
    },
  };
}
