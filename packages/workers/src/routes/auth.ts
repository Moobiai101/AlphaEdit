import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import { SignJWT } from 'jose';
import type { Env, ApiResponse, UserContext } from '@/types/env';
import { authMiddleware } from '@/middleware/auth';

export const authRoutes = new Hono<{ Bindings: Env }>();

// Validation schemas
const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required')
});

const registerSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().min(1, 'Last name is required'),
  organizationName: z.string().optional()
});

/**
 * Generate JWT token for authenticated user
 */
const generateJWT = async (
  user: any,
  env: Env,
  subscription: any = null
): Promise<string> => {
  const secret = new TextEncoder().encode(env.JWT_SECRET);
  const now = Math.floor(Date.now() / 1000);
  
  const payload: UserContext = {
    userId: user.id,
    organizationId: user.organizations?.[0]?.id || null,
    subscriptionPlan: subscription?.subscription_plans?.plan_name || 'free',
    email: user.email,
    role: user.role || 'user',
    iat: now,
    exp: now + (24 * 60 * 60) // 24 hours
  };
  
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(now)
    .setExpirationTime(now + (24 * 60 * 60))
    .setIssuer(env.JWT_ISSUER)
    .sign(secret);
};

/**
 * User registration endpoint
 * Creates user account and default organization
 */
authRoutes.post('/register', 
  zValidator('json', registerSchema),
  async (c) => {
    try {
      const { email, password, firstName, lastName, organizationName } = c.req.valid('json');
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Check if user already exists
      const { data: existingUser } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .single();

      if (existingUser) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'USER_EXISTS',
            message: 'A user with this email already exists'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 409);
      }

      // Create organization first
      const { data: organization, error: orgError } = await supabase
        .from('organizations')
        .insert({
          name: organizationName || `${firstName} ${lastName}`,
          owner_email: email,
          settings: {}
        })
        .select()
        .single();

      if (orgError) {
        console.error('Organization creation error:', orgError);
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'ORGANIZATION_ERROR',
            message: 'Failed to create organization'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 500);
      }

      // Create user
      const { data: user, error: userError } = await supabase
        .from('users')
        .insert({
          email,
          password_hash: password, // In production, this should be hashed
          first_name: firstName,
          last_name: lastName,
          role: 'user',
          is_active: true,
          profile_settings: {}
        })
        .select()
        .single();

      if (userError) {
        console.error('User creation error:', userError);
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'USER_CREATION_ERROR',
            message: 'Failed to create user account'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 500);
      }

      // Create organization membership
      const { error: membershipError } = await supabase
        .from('organization_memberships')
        .insert({
          organization_id: organization.id,
          user_id: user.id,
          role: 'owner',
          is_active: true
        });

      if (membershipError) {
        console.error('Membership creation error:', membershipError);
      }

      // Create default subscription
      const { data: freePlan } = await supabase
        .from('subscription_plans')
        .select('id')
        .eq('plan_name', 'free')
        .single();

      if (freePlan) {
        await supabase
          .from('user_subscriptions')
          .insert({
            user_id: user.id,
            subscription_plan_id: freePlan.id,
            is_active: true,
            starts_at: new Date().toISOString(),
            current_period_start: new Date().toISOString(),
            current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
          });
      }

      // Generate JWT token
      const token = await generateJWT(user, c.env);

      return c.json<ApiResponse>({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            firstName: user.first_name,
            lastName: user.last_name,
            role: user.role
          },
          organization: {
            id: organization.id,
            name: organization.name
          },
          token,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 201);

    } catch (error) {
      console.error('Registration error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'REGISTRATION_ERROR',
          message: 'Failed to register user'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }
  }
);

/**
 * User login endpoint
 * Authenticates user and returns JWT token
 */
authRoutes.post('/login',
  zValidator('json', loginSchema),
  async (c) => {
    try {
      const { email, password } = c.req.valid('json');
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Get user with organization info
      const { data: user, error: userError } = await supabase
        .from('users')
        .select(`
          *,
          organization_memberships (
            organization_id,
            role,
            organizations (
              id,
              name
            )
          )
        `)
        .eq('email', email)
        .eq('is_active', true)
        .single();

      if (userError || !user) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      // In production, verify password hash
      if (user.password_hash !== password) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 401);
      }

      // Get user's current subscription
      const { data: subscription } = await supabase
        .from('user_subscriptions')
        .select(`
          subscription_plans (
            plan_name,
            limits,
            features
          )
        `)
        .eq('user_id', user.id)
        .eq('is_active', true)
        .single();

      // Create user session
      const sessionExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const { data: session } = await supabase
        .from('user_sessions')
        .insert({
          user_id: user.id,
          expires_at: sessionExpiresAt.toISOString(),
          is_active: true,
          session_data: {
            loginTime: new Date().toISOString(),
            userAgent: c.req.header('User-Agent'),
            clientIP: c.req.header('CF-Connecting-IP')
          }
        })
        .select()
        .single();

      // Generate JWT token
      const token = await generateJWT(user, c.env, subscription);

      return c.json<ApiResponse>({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            firstName: user.first_name,
            lastName: user.last_name,
            role: user.role
          },
          organization: user.organization_memberships?.[0]?.organizations || null,
          subscription: subscription?.subscription_plans || null,
          token,
          sessionId: session?.id,
          expiresAt: sessionExpiresAt.toISOString()
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      });

    } catch (error) {
      console.error('Login error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'LOGIN_ERROR',
          message: 'Failed to authenticate user'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }
  }
);

/**
 * Logout endpoint
 * Invalidates user session
 */
authRoutes.post('/logout',
  authMiddleware(),
  async (c) => {
    try {
      const user = c.get('user') as UserContext;
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Deactivate all user sessions
      await supabase
        .from('user_sessions')
        .update({ is_active: false })
        .eq('user_id', user.userId);

      return c.json<ApiResponse>({
        success: true,
        data: {
          message: 'Successfully logged out'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      });

    } catch (error) {
      console.error('Logout error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'LOGOUT_ERROR',
          message: 'Failed to logout user'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }
  }
);

/**
 * Get current user profile
 */
authRoutes.get('/me',
  authMiddleware(),
  async (c) => {
    try {
      const user = c.get('user') as UserContext;
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      const { data: userProfile } = await supabase
        .from('users')
        .select(`
          id,
          email,
          first_name,
          last_name,
          role,
          profile_settings,
          created_at,
          organization_memberships (
            role,
            organizations (
              id,
              name,
              settings
            )
          )
        `)
        .eq('id', user.userId)
        .single();

      const { data: subscription } = await supabase
        .from('user_subscriptions')
        .select(`
          subscription_plans (
            plan_name,
            limits,
            features
          ),
          starts_at,
          current_period_end
        `)
        .eq('user_id', user.userId)
        .eq('is_active', true)
        .single();

      return c.json<ApiResponse>({
        success: true,
        data: {
          user: userProfile,
          subscription: subscription?.subscription_plans,
          subscriptionPeriod: {
            startsAt: subscription?.starts_at,
            currentPeriodEnd: subscription?.current_period_end
          }
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      });

    } catch (error) {
      console.error('Profile fetch error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROFILE_ERROR',
          message: 'Failed to fetch user profile'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }
  }
);

export default authRoutes;
