import { createApiHandler } from '../server/vercel-handler.mjs';

export default createApiHandler({
  methods: ['GET'],
  action: ({ service, context }) => service.getPublicState(context.visitorId),
});
