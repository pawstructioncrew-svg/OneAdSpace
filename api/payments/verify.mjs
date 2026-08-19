import { createApiHandler } from '../../server/vercel-handler.mjs';

export default createApiHandler({
  methods: ['POST'],
  mutation: true,
  action: ({ service, body, context }) => service.verifyPayment(body, context),
});
