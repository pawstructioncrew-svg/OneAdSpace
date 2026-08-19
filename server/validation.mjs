import { AppError } from './errors.mjs';

/** @typedef {import('./types.d.mts').BidInput} BidInput */
/** @typedef {import('./types.d.mts').FieldLimits} FieldLimits */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:']);

/** @param {unknown} input @returns {Record<string, unknown>} */
function requireObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Request body must be a JSON object.', {
      code: 'INVALID_BODY',
      status: 400,
    });
  }
  return /** @type {Record<string, unknown>} */ (input);
}

/**
 * @param {unknown} input
 * @param {string} fieldName
 * @param {number} minimumLength
 * @param {number} maximumLength
 */
function requireTrimmedString(input, fieldName, minimumLength, maximumLength) {
  if (typeof input !== 'string') {
    throw new AppError(`${fieldName} is required.`, {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: fieldName },
    });
  }

  const value = input.trim();
  if (value.length < minimumLength || value.length > maximumLength) {
    throw new AppError(
      `${fieldName} must be between ${minimumLength} and ${maximumLength} characters.`,
      { code: 'INVALID_FIELD', status: 400, details: { field: fieldName } },
    );
  }
  return value;
}

/** @param {unknown} input @param {FieldLimits} fields @returns {BidInput} */
export function validateBidInput(input, fields) {
  const body = requireObject(input);
  const brandName = requireTrimmedString(
    body.brandName,
    'brandName',
    fields.brandMinimumLength,
    fields.brandMaximumLength,
  );
  const headline = requireTrimmedString(
    body.headline,
    'headline',
    fields.headlineMinimumLength,
    fields.headlineMaximumLength,
  );
  const contactEmail = requireTrimmedString(
    body.contactEmail,
    'contactEmail',
    3,
    fields.emailMaximumLength,
  ).toLowerCase();

  if (!EMAIL_PATTERN.test(contactEmail)) {
    throw new AppError('contactEmail must be a valid email address.', {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: 'contactEmail' },
    });
  }

  const destinationValue = requireTrimmedString(
    body.destinationUrl,
    'destinationUrl',
    8,
    fields.urlMaximumLength,
  );

  /** @type {URL} */
  let destinationUrl;
  try {
    destinationUrl = new URL(destinationValue);
  } catch {
    throw new AppError('destinationUrl must be a valid absolute URL.', {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: 'destinationUrl' },
    });
  }

  if (!ALLOWED_URL_PROTOCOLS.has(destinationUrl.protocol)) {
    throw new AppError('destinationUrl must use http or https.', {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: 'destinationUrl' },
    });
  }

  const amountCents = body.amountCents;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new AppError('amountCents must be a positive integer.', {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: 'amountCents' },
    });
  }

  if (body.acceptedTerms !== true) {
    throw new AppError('You must accept the bid commitment.', {
      code: 'TERMS_REQUIRED',
      status: 400,
      details: { field: 'acceptedTerms' },
    });
  }

  return {
    brandName,
    headline,
    contactEmail,
    destinationUrl: destinationUrl.toString(),
    amountCents,
  };
}

/** @param {unknown} input @returns {{ optionId: string }} */
export function validateVoteInput(input) {
  const body = requireObject(input);
  if (typeof body.optionId !== 'string' || body.optionId.length === 0) {
    throw new AppError('optionId is required.', {
      code: 'INVALID_FIELD',
      status: 400,
      details: { field: 'optionId' },
    });
  }
  return { optionId: body.optionId };
}

/** @param {unknown} visitorId @param {FieldLimits} fields */
export function normalizeVisitorId(visitorId, fields) {
  if (typeof visitorId !== 'string') return null;
  const value = visitorId.trim();
  if (
    value.length < fields.visitorIdMinimumLength ||
    value.length > fields.visitorIdMaximumLength ||
    !VISITOR_ID_PATTERN.test(value)
  ) {
    return null;
  }
  return value;
}
