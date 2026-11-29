import { SetMetadata } from '@nestjs/common'

export const READ_ONLY_REQUEST = 'polycheck:read-only-request'

/**
 * For a POST that only computes an answer from what it is sent, such as a preview. It changes nothing, so
 * the activity log does not record it. Never put this on a route that writes.
 */
export const ReadOnlyRequest = () => SetMetadata(READ_ONLY_REQUEST, true)
