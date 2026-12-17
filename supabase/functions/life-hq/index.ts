import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { pipeline } from '@supabase/middleware'
import { withOAuthProtectedResource, withSupabase } from '@supabase/server'
import { registerTools } from './tools.ts'

Deno.serve(
  pipeline(
    // 1. Tell MCP clients how to sign in  2. Verify the token, give us a client scoped to that user
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    async (req, { supabase }) => {
      // Fresh server per request: Edge Functions keep no state between calls
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: 'life-hq', version: '1.0.0' })
        registerTools(server, supabase, req.headers.get('Authorization') ?? '')
        return server
      })
      return handler.fetch(req)
    },
  ),
)