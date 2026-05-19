/**
 * @roff-systems/core — shared engine for all builder cockpits.
 *
 * Public exports:
 *   - parseUpload — main dispatcher
 *   - detectSourceType — filename → SourceType
 *   - normalize utilities (alias resolution)
 *   - types
 */

export { parseUpload, detectSourceType } from './parsers/index';
export {
  loadAgentAliasMap,
  loadCommunityAliasMap,
  normalizeKey,
  resolveAlias,
} from './normalize/index';
export { createServiceClient } from './supabase';
export type {
  Json,
  SourceType,
  ParseResult,
  ParseWarning,
  ParseError,
  ParserContext,
  DateRange,
} from './types';
