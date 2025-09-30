import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import type { Env, ApiResponse, UserContext } from '@/types/env';

export const projectRoutes = new Hono<{ Bindings: Env }>();

// Validation schemas
const createProjectSchema = z.object({
  name: z.string().min(1, 'Project name is required').max(100, 'Project name too long'),
  description: z.string().optional(),
  templateId: z.string().uuid().optional(),
  settings: z.object({
    resolution: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive()
    }).optional(),
    frameRate: z.number().positive().optional(),
    duration: z.number().positive().optional()
  }).optional()
});

const updateProjectSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().optional(),
  settings: z.object({
    resolution: z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive()
    }).optional(),
    frameRate: z.number().positive().optional(),
    duration: z.number().positive().optional()
  }).optional()
});

/**
 * Create a new project
 */
projectRoutes.post('/',
  zValidator('json', createProjectSchema),
  async (c) => {
    try {
      const user = c.get('user') as UserContext;
      const { name, description, templateId, settings } = c.req.valid('json');
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Check user's project limit based on subscription
      const { data: userSubscription } = await supabase
        .from('user_subscriptions')
        .select(`
          subscription_plans (
            limits
          )
        `)
        .eq('user_id', user.userId)
        .eq('is_active', true)
        .maybeSingle();

      const planLimits = (userSubscription as any)?.subscription_plans?.limits as any;
      const projectLimit = planLimits?.projects || 3;
      
      // Count existing projects
      const { count: existingProjectsCount } = await supabase
        .from('projects')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.userId)
        .eq('is_deleted', false);

      if (existingProjectsCount && existingProjectsCount >= projectLimit) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'PROJECT_LIMIT_EXCEEDED',
            message: `You have reached your project limit of ${projectLimit}. Upgrade your plan to create more projects.`,
            details: {
              currentCount: existingProjectsCount,
              limit: projectLimit
            }
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 429);
      }

      // Get template if specified
      let templateData = null;
      if (templateId) {
        const { data: template } = await supabase
          .from('project_templates')
          .select('*')
          .eq('id', templateId)
          .eq('is_active', true)
          .single();
        
        templateData = template;
      }

      // Default project settings
      const defaultSettings = {
        resolution: { width: 1920, height: 1080 },
        frameRate: 30,
        duration: 60,
        ...templateData?.default_settings,
        ...settings
      };

      // Create project
      const { data: project, error: projectError } = await supabase
        .from('projects')
        .insert({
          user_id: user.userId,
          name,
          description: description || '',
          settings: defaultSettings,
          template_id: templateId || null,
          status: 'draft',
          is_deleted: false
        })
        .select()
        .single();

      if (projectError) {
        console.error('Project creation error:', projectError);
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'PROJECT_CREATION_ERROR',
            message: 'Failed to create project'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 500);
      }

      // Create initial project version
      const { data: initialVersion } = await supabase
        .from('project_versions')
        .insert({
          project_id: project.id,
          version_number: 1,
          changes_summary: 'Initial project creation',
          timeline_data: { tracks: [], clips: [] },
          created_by: user.userId
        })
        .select()
        .single();

      return c.json<ApiResponse>({
        success: true,
        data: {
          project: {
            id: project.id,
            name: project.name,
            description: project.description,
            settings: project.settings,
            status: project.status,
            createdAt: project.created_at,
            updatedAt: project.updated_at
          },
          initialVersion: initialVersion ? {
            id: initialVersion.id,
            versionNumber: initialVersion.version_number
          } : null
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 201);

    } catch (error) {
      console.error('Project creation error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROJECT_ERROR',
          message: 'Failed to create project'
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
 * Get user's projects
 */
projectRoutes.get('/', async (c) => {
  try {
    const user = c.get('user') as UserContext;
    const page = parseInt(c.req.query('page') || '1');
    const limit = Math.min(parseInt(c.req.query('limit') || '20'), 100);
    const status = c.req.query('status');
    const search = c.req.query('search');
    
    const supabase = createClient(
      c.env.SUPABASE_URL,
      c.env.SUPABASE_SERVICE_ROLE_KEY
    );

    let query = supabase
      .from('projects')
      .select(`
        id,
        name,
        description,
        settings,
        status,
        created_at,
        updated_at,
        template_id,
        project_templates (
          name,
          thumbnail_url
        )
      `, { count: 'exact' })
      .eq('user_id', user.userId)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false });

    // Add filters
    if (status) {
      query = query.eq('status', status);
    }

    if (search) {
      query = query.ilike('name', `%${search}%`);
    }

    // Add pagination
    const offset = (page - 1) * limit;
    query = query.range(offset, offset + limit - 1);

    const { data: projects, error, count } = await query;

    if (error) {
      console.error('Projects fetch error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROJECTS_FETCH_ERROR',
          message: 'Failed to fetch projects'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 500);
    }

    const totalPages = Math.ceil((count || 0) / limit);

    return c.json<ApiResponse>({
      success: true,
      data: {
        projects: projects || [],
        pagination: {
          page,
          limit,
          total: count || 0,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1
        }
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Projects fetch error:', error);
    return c.json<ApiResponse>({
      success: false,
      error: {
        code: 'PROJECTS_ERROR',
        message: 'Failed to fetch projects'
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    }, 500);
  }
});

/**
 * Get specific project by ID
 */
projectRoutes.get('/:id', async (c) => {
  try {
    const user = c.get('user') as UserContext;
    const projectId = c.req.param('id');
    
    if (!projectId) {
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'INVALID_PROJECT_ID',
          message: 'Project ID is required'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 400);
    }

    const supabase = createClient(
      c.env.SUPABASE_URL,
      c.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: project, error } = await supabase
      .from('projects')
      .select(`
        *,
        project_templates (
          name,
          description,
          thumbnail_url
        ),
        project_versions (
          id,
          version_number,
          changes_summary,
          created_at,
          timeline_data
        )
      `)
      .eq('id', projectId)
      .eq('user_id', user.userId)
      .eq('is_deleted', false)
      .single();

    if (error || !project) {
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found or you do not have access to it'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 404);
    }

    return c.json<ApiResponse>({
      success: true,
      data: {
        project
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Project fetch error:', error);
    return c.json<ApiResponse>({
      success: false,
      error: {
        code: 'PROJECT_ERROR',
        message: 'Failed to fetch project'
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    }, 500);
  }
});

/**
 * Update project
 */
projectRoutes.put('/:id',
  zValidator('json', updateProjectSchema),
  async (c) => {
    try {
      const user = c.get('user') as UserContext;
      const projectId = c.req.param('id');
      const updates = c.req.valid('json');
      
      const supabase = createClient(
        c.env.SUPABASE_URL,
        c.env.SUPABASE_SERVICE_ROLE_KEY
      );

      // Verify project ownership
      const { data: existingProject } = await supabase
        .from('projects')
        .select('id, settings')
        .eq('id', projectId)
        .eq('user_id', user.userId)
        .eq('is_deleted', false)
        .single();

      if (!existingProject) {
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'PROJECT_NOT_FOUND',
            message: 'Project not found or you do not have access to it'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 404);
      }

      // Merge settings if provided
      const updatedSettings = updates.settings 
        ? { ...existingProject.settings, ...updates.settings }
        : existingProject.settings;

      // Update project
      const { data: updatedProject, error: updateError } = await supabase
        .from('projects')
        .update({
          ...updates,
          settings: updatedSettings,
          updated_at: new Date().toISOString()
        })
        .eq('id', projectId)
        .select()
        .single();

      if (updateError) {
        console.error('Project update error:', updateError);
        return c.json<ApiResponse>({
          success: false,
          error: {
            code: 'PROJECT_UPDATE_ERROR',
            message: 'Failed to update project'
          },
          meta: {
            requestId: c.get('requestId'),
            timestamp: new Date().toISOString()
          }
        }, 500);
      }

      return c.json<ApiResponse>({
        success: true,
        data: {
          project: updatedProject
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      });

    } catch (error) {
      console.error('Project update error:', error);
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROJECT_ERROR',
          message: 'Failed to update project'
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
 * Delete project (soft delete)
 */
projectRoutes.delete('/:id', async (c) => {
  try {
    const user = c.get('user') as UserContext;
    const projectId = c.req.param('id');
    
    const supabase = createClient(
      c.env.SUPABASE_URL,
      c.env.SUPABASE_SERVICE_ROLE_KEY
    );

    // Verify project ownership and soft delete
    const { data: deletedProject, error } = await supabase
      .from('projects')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString()
      })
      .eq('id', projectId)
      .eq('user_id', user.userId)
      .eq('is_deleted', false)
      .select('id, name')
      .single();

    if (error || !deletedProject) {
      return c.json<ApiResponse>({
        success: false,
        error: {
          code: 'PROJECT_NOT_FOUND',
          message: 'Project not found or you do not have access to it'
        },
        meta: {
          requestId: c.get('requestId'),
          timestamp: new Date().toISOString()
        }
      }, 404);
    }

    return c.json<ApiResponse>({
      success: true,
      data: {
        message: 'Project deleted successfully',
        projectId: deletedProject.id,
        projectName: deletedProject.name
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Project deletion error:', error);
    return c.json<ApiResponse>({
      success: false,
      error: {
        code: 'PROJECT_ERROR',
        message: 'Failed to delete project'
      },
      meta: {
        requestId: c.get('requestId'),
        timestamp: new Date().toISOString()
      }
    }, 500);
  }
});

export default projectRoutes;
