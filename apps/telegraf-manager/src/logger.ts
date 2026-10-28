import { Logger } from '@nestjs/common';

export interface LogContext {
  appClassName?: string;
  jobId?: string;
}

const logger = new Logger('telegraf-manager');

function fmt(message: string, context?: LogContext): string {
  const tag = [context?.appClassName, context?.jobId].filter(Boolean).join(':');
  return tag ? `[${tag}] ${message}` : message;
}

export function logDebug(message: string, context?: LogContext): void {
  logger.debug(fmt(message, context));
}

export function logInfo(message: string, context?: LogContext): void {
  logger.log(fmt(message, context));
}

export function logWarning(message: string, context?: LogContext): void {
  logger.warn(fmt(message, context));
}

export function logError(message: string, context?: LogContext): void {
  logger.error(fmt(message, context));
}
