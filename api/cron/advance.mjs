import { assertCronAuthorization, createApiHandler } from '../../server/vercel-handler.mjs';

export default createApiHandler({
  methods: ['GET'],
  action: ({ request, service }) => {
    assertCronAuthorization(request);
    return service.advance();
  },
});
