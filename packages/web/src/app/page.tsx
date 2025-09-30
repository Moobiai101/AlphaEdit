'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ProjectCache, ProjectData } from '@alphaedit/shared/types/storage';
import { DEFAULT_PROJECT_SETTINGS } from '@alphaedit/shared/constants/storage';
import { webStorageManager } from '@/lib/storage/web-storage-manager';

export default function LandingPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectCache[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const loadProjects = useCallback(async () => {
    try {
      const list = await webStorageManager.listProjects();
      setProjects(list);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { loadProjects().catch(console.error); }, [loadProjects]);

  const handleCreateProject = useCallback(async () => {
    const projectData: ProjectData = {
      name: 'Untitled Project',
      description: '',
      settings: { ...DEFAULT_PROJECT_SETTINGS },
      timeline: { tracks: [], duration: 0, zoom: 1, playheadPosition: 0 },
      mediaAssets: [],
      lastModified: new Date()
    };

    const id = await webStorageManager.saveProject(projectData);
    router.push(`/editor?projectId=${id}`);
  }, [router]);

  const ProjectGrid = useMemo(() => (
    <div className="card-grid home-projects">
      {projects.map((p) => (
        <button key={p.id} className="card" onClick={() => router.push(`/editor?projectId=${p.id}`)}>
          <div className="card-thumb" />
          <div className="card-body">
            <div>
              <div className="card-title">{p.data?.name || 'Untitled'}</div>
              <div className="card-meta">Updated {new Date(p.lastSync).toLocaleString()}</div>
            </div>
            <span className="badge" style={{boxShadow:'0 6px 16px rgba(61,21,107,.28)'}}>OPEN</span>
          </div>
        </button>
      ))}
    </div>
  ), [projects, router]);

  // Initialize safe upgrade system on landing page
  useEffect(() => {
    const initializeApp = async () => {
      try {
        console.log('Initializing app on landing page...');
        
        // Ensure database is ready and upgraded safely
        await webStorageManager.initializeSafeUpgradeSystem();
        
        console.log('App initialization completed');
      } catch (error) {
        console.error('Failed to initialize app:', error);
      }
    };

    initializeApp();
  }, []);

  return (
    <div className="home-layout" suppressHydrationWarning>
      {/* Left nav (CapCut style) */}
      <nav className="home-nav">
        <div className="brand-row">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 5h18M3 12h18M3 19h18" stroke="url(#g)" strokeWidth="2" strokeLinecap="round"/><defs><linearGradient id="g" x1="3" x2="21" y1="5" y2="19" gradientUnits="userSpaceOnUse"><stop stopColor="var(--accent)"/><stop offset="1" stopColor="var(--accent-2)"/></linearGradient></defs></svg>
          AlphaEdit <span className="badge">AI</span>
        </div>

        <div className="nav-group">
          <button className="nav-item active">Start</button>
          <button className="nav-item">Templates</button>
          <button className="nav-item">Recent drafts</button>
          <button className="nav-item">AI asset hub</button>
          <button className="nav-item">Share and schedule</button>
          <button className="nav-item">AI tools</button>
        </div>

        <div className="separator" />

        <div className="nav-group">
          <div className="small" style={{opacity:.8}}>Spaces</div>
          <button className="nav-item">Default space</button>
          <button className="nav-item">Create new space</button>
        </div>
      </nav>

      {/* Main content */}
      <main className="home-main">
        {/* Hero */}
        <section className="home-hero">
          <div>
            <div className="title">Create anything with AI, your way</div>
            <div className="subtitle">Starting with a blank slate, ready templates, or some AI magic, you choose.</div>
            <div className="actions">
              <button className="btn btn-primary" onClick={handleCreateProject}>Create new</button>
              <button className="btn" onClick={() => router.push('/assets')}>Open assets</button>
            </div>
          </div>
          <div style={{display:'grid', gridAutoFlow:'column', gap:8}}>
            <button className="btn active">Video</button>
            <button className="btn">Image</button>
          </div>
        </section>

        {/* Quick starts */}
        <section className="home-section">
          <h3>You may want to try</h3>
          <div className="home-tiles">
            <div className="tile">
              <div>New video</div>
              <button className="btn" onClick={handleCreateProject}>Start</button>
            </div>
            <div className="tile">
              <div>Free AI video maker</div>
              <button className="btn">Try now</button>
            </div>
            <div className="tile">
              <div>AI captions</div>
              <button className="btn">New</button>
            </div>
            <div className="tile">
              <div>Brainstorm with AI</div>
              <button className="btn">New</button>
            </div>
          </div>
        </section>

        {/* Projects */}
        <section className="home-section home-projects">
          <div className="header-row">
            <h3>Your projects</h3>
            <button className="btn btn-primary" onClick={handleCreateProject}>New Project</button>
          </div>

          {isLoading ? (
            <div className="card" style={{padding:20}}>Loading...</div>
          ) : projects.length === 0 ? (
            <div className="card" style={{padding:28, textAlign:'center'}}>
              <div style={{fontWeight:700, fontSize:18, marginBottom:8}}>Create your first project</div>
              <div className="small" style={{marginBottom:16}}>All projects remain local for speed and privacy.</div>
              <button className="btn btn-primary" onClick={handleCreateProject}>Create New Project</button>
            </div>
          ) : (
            ProjectGrid
          )}
        </section>
      </main>
    </div>
  );
}
