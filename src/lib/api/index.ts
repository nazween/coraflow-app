/**
 * The API client of CoraFlow (plan sections 5 and 9.2).
 *
 *   configureApi({ baseUrl, getToken, getDeviceId, appVersion, buildNumber, platform })   once, in the shell
 *   api.get / post / put / patch / delete / upload / request                              return {data, meta}
 *   ApiError                                                                              what every failure throws
 *   apiEvents.on('auth:expired' | 'auth:forced' | 'auth:forbidden' | 'app:upgrade', fn)   what the shell reacts to
 *   newIdempotencyKey()                                                                   a uuid v4 for a write
 *   PortalImage, usePortalImageSource, portalImageSource                                  a picture on the portal, with the bearer
 */
export { authHeaders, getAccessToken } from './authHeaders';
export { PortalImage } from './PortalImage';
export type { PortalImageProps } from './PortalImage';
export { portalImageSource, portalImageSourceWith, portalImageTarget } from './portalSource';
export type { PortalImageSource, PortalImageTarget } from './portalSource';
export { usePortalImageHeaders, usePortalImageSource, usePortalImageSources, usePortalPhotos } from './usePortalImage';
export { api } from './client';
export { configureApi } from './config';
export { ApiError, isApiError } from './errors';
export type { ApiErrorInit } from './errors';
export { apiEvents } from './events';
export type { ApiEventListener, ApiEventName, ApiEventPayload } from './events';
export { newIdempotencyKey } from './idempotency';
export type {
  ApiConfig,
  ApiErrorBody,
  ApiErrorObject,
  ApiMeta,
  ApiResult,
  CursorMeta,
  DeleteOptions,
  FetchLike,
  FetchResponseLike,
  HttpMethod,
  PageMeta,
  PageNumberMeta,
  QueryParams,
  QueryValue,
  RawRequestOptions,
  RequestOptions,
  UploadOptions,
} from './types';
