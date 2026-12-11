export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'jabutefy Social Network API',
    version: '1.0.0',
    description:
      'REST & WebSocket API backing jabutefy web and Android clients with PostgreSQL persistence.',
  },
  servers: [{ url: '/api' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT / Supabase Access Token',
      },
    },
  },
  paths: {
    '/health': { get: { summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/auth/register': { post: { summary: 'Register new user account' } },
    '/auth/login': { post: { summary: 'Sign in with email or username and password' } },
    '/auth/supabase-sync': { post: { summary: 'Sync Supabase Auth session' } },
    '/auth/me': {
      get: { summary: 'Get authenticated profile & settings' },
      patch: { summary: 'Update profile & privacy settings' },
      delete: { summary: 'Deactivate/delete user account' },
    },
    '/users/{username}': { get: { summary: 'Get user public profile' } },
    '/friends': { get: { summary: 'List friends and friend requests' } },
    '/friends/request': { post: { summary: 'Send friend request' } },
    '/friends/respond': { post: { summary: 'Accept or reject friend request' } },
    '/posts/feed': { get: { summary: 'Ranked & filtered news feed' } },
    '/posts': { post: { summary: 'Create post (text, image, video, link, share)' } },
    '/posts/{id}/react': { post: { summary: 'Set or toggle reaction on a post' } },
    '/posts/{id}/comments': {
      get: { summary: 'List post comments' },
      post: { summary: 'Create comment or nested reply' },
    },
    '/stories': {
      get: { summary: 'List active non-expired stories' },
      post: { summary: 'Create 24-hour story' },
    },
    '/conversations': {
      get: { summary: 'List user conversations with unread counts' },
      post: { summary: 'Create or open 1:1 or group conversation' },
    },
    '/conversations/{id}/messages': {
      get: { summary: 'List conversation messages' },
      post: { summary: 'Persist message to PostgreSQL and broadcast over WebSocket' },
    },
    '/groups': {
      get: { summary: 'List groups' },
      post: { summary: 'Create group' },
    },
    '/pages': {
      get: { summary: 'List public pages' },
      post: { summary: 'Create public page' },
    },
    '/marketplace': {
      get: { summary: 'Search & filter marketplace listings' },
      post: { summary: 'Create product listing' },
    },
    '/events': {
      get: { summary: 'List visible events' },
      post: { summary: 'Create event' },
    },
    '/search': { get: { summary: 'Global permission-aware search across all entities' } },
    '/notifications': { get: { summary: 'List user notifications' } },
    '/media/upload': { post: { summary: 'Validated media upload' } },
    '/admin/overview': { get: { summary: 'Admin platform statistics' } },
    '/admin/reports': { get: { summary: 'List moderation reports' } },
    '/admin/audit-logs': { get: { summary: 'Immutable admin audit logs' } },
  },
};
