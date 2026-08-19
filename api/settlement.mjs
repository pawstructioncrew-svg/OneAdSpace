import { createApiHandler } from '../server/vercel-handler.mjs';

export default createApiHandler({
  methods: ['GET'],
  action: async ({ service, context }) => {
    const state = await service.getPublicState(context.visitorId);
    return { settlement: state.settlement, serverTime: state.serverTime };
  },
});
