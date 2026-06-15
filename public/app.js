document.addEventListener('alpine:init', () => {
  Alpine.data('app', () => {
    let chartInstances = { daily: null, model: null };

    return {
      lang: 'zh',
      theme: 'light',
      tab: 'overview',
      compareMode: false,
      compareIds: [],
      loading: false,
      error: null,
      selectedProjectId: '',
      projects: [],
      stats: null,
      sessionFilter: { search: '', project_id: '', parent_only: false, page: 0, pageSize: 50 },
      sessions: [],
      sessionTotal: 0,
      currentSessionId: null,
      detail: null,
      detailMessages: [],
      detailTree: null,
      detailSteps: [],
      detailDuration: null,
      detailSection: 'tree',
      expandedMessages: {},
      expandedParts: {},
      traceAvailable: false,
      traceFiles: [],
      traceFile: null,
      traceEvents: [],
      traceFilter: '',
      traceLoading: false,

      async init() {
        const savedTheme = localStorage.getItem('opentrace.theme');
        this.theme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        document.documentElement.setAttribute('data-theme', this.theme);
        const saved = localStorage.getItem('opentrace.lang');
        this.lang = saved || (navigator.language.startsWith('zh') ? 'zh' : 'en');
        await this.loadProjects();
        await this.loadOverview();
      },

      t(key) {
        const dict = this.lang === 'zh' ? window.I18N_ZH : window.I18N_EN;
        return (dict && dict[key]) || (window.I18N_EN && window.I18N_EN[key]) || key;
      },

      fmtTime(ms) {
        if (!ms) return '-';
        const d = new Date(typeof ms === 'string' ? Number(ms) : ms);
        if (isNaN(d.getTime())) return '-';
        const locale = this.lang === 'zh' ? 'zh-CN' : 'en-US';
        return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(d);
      },

      fmtNumber(n) {
        if (n == null) return '-';
        return new Intl.NumberFormat('en-US').format(n);
      },

      fmtCost(n) {
        if (n == null || typeof n !== 'number') return '-';
        return '$' + n.toFixed(4);
      },
      fmtDuration(ms) {
        if (ms == null || ms <= 0) return '-';
        const seconds = Math.floor(ms / 1000);
        if (seconds < 60) return seconds + 's';
        const minutes = Math.floor(seconds / 60);
        const secs = seconds % 60;
        if (minutes < 60) return minutes + 'm ' + secs + 's';
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        return hours + 'h ' + mins + 'm';
      },
      get tokensTotal() {
        if (!this.stats || !this.stats.total_tokens) return 0;
        const t = this.stats.total_tokens;
        return (t.input||0) + (t.output||0) + (t.reasoning||0) + (t.cache_read||0) + (t.cache_write||0);
      },
      setLang(lang) {
        this.lang = lang;
        localStorage.setItem('opentrace.lang', lang);
        if (this.tab === 'overview' && this.stats) {
          this.$nextTick(() => { this.renderCharts(); });
        }
      },
      setTheme(theme) {
        this.theme = theme;
        localStorage.setItem('opentrace.theme', theme);
        document.documentElement.setAttribute('data-theme', theme);
        this.$nextTick(() => { if (this.stats) this.renderCharts(); });
      },

      setTab(tab) {
        this.tab = tab;
        this.error = null;
        if (tab !== 'overview') {
          this.destroyCharts();
        }
        if (tab === 'overview') {
          this.$nextTick(() => { if (this.stats) this.renderCharts(); });
        }
        if (tab === 'sessions' && this.sessions.length === 0) {
          this.loadSessions();
        }
        if (tab === 'compare' && this.sessions.length === 0) {
          this.loadSessions();
        }
        if (tab === 'trace' && this.traceFiles.length === 0) {
          this.loadTraceLogs();
        }
      },

      async loadProjects() {
        try {
          const res = await fetch('/api/projects');
          if (!res.ok) throw new Error(res.statusText);
          this.projects = (await res.json()).projects || [];
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        }
      },
      async loadOverview() {
        this.loading = true;
        this.error = null;
        try {
          const params = this.selectedProjectId ? '?project_id=' + this.selectedProjectId : '';
          const res = await fetch('/api/stats' + params);
          if (!res.ok) throw new Error(res.statusText);
          this.stats = await res.json();
          this.$nextTick(() => { this.renderCharts(); });
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        } finally {
          this.loading = false;
        }
      },
      async loadSessions() {
        this.loading = true;
        this.error = null;
        try {
          const f = this.sessionFilter;
          const params = new URLSearchParams();
          if (f.search) params.set('search', f.search);
          if (f.project_id) params.set('project_id', f.project_id);
          if (f.parent_only) params.set('parent_only', '1');
          params.set('limit', String(f.pageSize));
          params.set('offset', String(f.page * f.pageSize));
          const res = await fetch('/api/sessions?' + params.toString());
          if (!res.ok) throw new Error(res.statusText);
          const data = await res.json();
          this.sessions = data.sessions || data;
          this.sessionTotal = data.total || this.sessions.length;
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        } finally {
          this.loading = false;
        }
      },

      goToPage(page) {
        if (page < 0) return;
        this.sessionFilter.page = page;
        this.loadSessions();
      },
      async openDetail(id) {
        this.currentSessionId = id;
        this.detail = null;
        this.detailMessages = [];
        this.detailTree = null;
        this.detailSteps = [];
        this.detailSection = 'tree';
        this.expandedMessages = {};
        this.expandedParts = {};
        this.tab = 'detail';
        this.loading = true;
        this.error = null;
        try {
          const [sessRes, msgsRes, treeRes, stepsRes] = await Promise.all([
            fetch('/api/sessions/' + id),
            fetch('/api/sessions/' + id + '/messages'),
            fetch('/api/sessions/' + id + '/children'),
            fetch('/api/sessions/' + id + '/steps')
          ]);
          if (!sessRes.ok) throw new Error(sessRes.status === 404 ? this.t('error.session_not_found') : sessRes.statusText);
          this.detail = await sessRes.json();
          this.detailDuration = this.detail.time_updated && this.detail.time_created 
            ? this.detail.time_updated - this.detail.time_created 
            : null;
          this.detailMessages = msgsRes.ok ? (await msgsRes.json()).messages || [] : [];
          this.detailTree = treeRes.ok ? (await treeRes.json()).tree : null;
          this.detailSteps = stepsRes.ok ? (await stepsRes.json()).steps || [] : [];
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        } finally {
          this.loading = false;
        }
      },
      destroyCharts() {
        if (chartInstances.daily) { chartInstances.daily.destroy(); chartInstances.daily = null; }
        if (chartInstances.model) { chartInstances.model.destroy(); chartInstances.model = null; }
      },

      renderCharts() {
        this.destroyCharts();
        if (!this.stats) return;

        const dark = this.theme === 'dark';
        const tickColor = dark ? '#94a3b8' : '#6b7280';
        const gridColor = dark ? '#334155' : '#e5e7eb';

        const dailyCanvas = document.getElementById('daily-cost-chart');
        if (dailyCanvas && this.stats.daily_cost && this.stats.daily_cost.length) {
          const labels = this.stats.daily_cost.map(d => d.date);
          const data = this.stats.daily_cost.map(d => d.cost);
          chartInstances.daily = new Chart(dailyCanvas, {
            type: 'line',
            data: {
              labels,
              datasets: [{
                label: this.t('overview.stat_cost'),
                data,
                borderColor: '#2563eb',
                backgroundColor: 'rgba(37,99,235,0.1)',
                fill: true,
                tension: 0.3,
                pointRadius: 2
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: {
                x: { ticks: { maxTicksLimit: 10, font: { size: 10 }, color: tickColor }, grid: { color: gridColor } },
                y: { ticks: { font: { size: 10 }, callback: v => '$' + v, color: tickColor }, grid: { color: gridColor } }
              }
            }
          });
        }

        const modelCanvas = document.getElementById('model-usage-chart');
        if (modelCanvas && this.stats.model_usage && this.stats.model_usage.length) {
          const labels = this.stats.model_usage.map(m => m.model || m.provider);
          const data = this.stats.model_usage.map(m => m.sessions);
          const colors = ['#2563eb','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#06b6d4','#f97316'];
          chartInstances.model = new Chart(modelCanvas, {
            type: 'doughnut',
            data: {
              labels,
              datasets: [{
                data,
                backgroundColor: colors.slice(0, labels.length),
                borderWidth: 1
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { position: 'bottom', labels: { font: { size: 10 }, padding: 12, color: tickColor } }
              }
            }
          });
        }
      },
      agentBadgeColor(agent) {
        const map = { build: 'badge-build', task: 'badge-task', plan: 'badge-plan' };
        return map[agent] || 'badge-agent';
      },

      toggleCompare() {
        this.compareMode = !this.compareMode;
        this.compareIds = [];
      },

      toggleCompareSelect(id) {
        const idx = this.compareIds.indexOf(id);
        if (idx >= 0) {
          this.compareIds.splice(idx, 1);
        } else {
          if (this.compareIds.length >= 3) return;
          this.compareIds.push(id);
        }
      },

      async doCompare() {
        if (this.compareIds.length < 2) return;
        const missing = this.compareIds.some(id => !this.sessions.find(s => s.id === id));
        if (missing) {
          this.sessionFilter.page = 0;
          this.sessionFilter.pageSize = 200;
          await this.loadSessions();
        }
        this.tab = 'compare';
      },

      getCompareSessions() {
        return this.sessions.filter(s => this.compareIds.includes(s.id));
      },

      shortenPath(p) {
        if (!p) return '';
        const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
        return parts.slice(-2).join('/') || p;
      },

      projectName(p) {
        if (p.name) return p.name;
        if (!p.worktree) return p.id;
        const parts = p.worktree.replace(/\\/g, '/').split('/').filter(Boolean);
        return parts[parts.length - 1] || p.id;
      },

      truncate(s, n) {
        if (!s) return '';
        if (s.length <= n) return s;
        return s.slice(0, n) + '...';
      },

      toggleMessage(idx) {
        this.expandedMessages = { ...this.expandedMessages, [idx]: !this.expandedMessages[idx] };
      },

      togglePart(mi, pi) {
        const key = mi + '_' + pi;
        this.expandedParts = { ...this.expandedParts, [key]: !this.expandedParts[key] };
      },
      renderTree(node) {
        if (!node) return '';
        const badgeClass = this.agentBadgeColor(node.agent);
        let html = '<div class="tree-node">';
        html += '<div class="node-row">';
        html += '<a href="#" onclick="window.__ot_nav(\'' + node.id + '\');return false">' + this.escapeHtml(node.title || node.id) + '</a>';
        if (node.agent) html += '<span class="badge ' + badgeClass + '">' + this.escapeHtml(node.agent) + '</span>';
        html += '<span class="mono text-muted" style="font-size:0.78rem">' + this.fmtDuration((node.time_updated||0) - (node.time_created||0)) + '</span>';
        html += '<span class="mono text-muted" style="font-size:0.78rem">' + this.fmtCost(node.cost) + '</span>';
        html += '</div>';
        if (node.children && node.children.length) {
          for (const child of node.children) {
            html += this.renderTree(child);
          }
        }
        html += '</div>';
        return html;
      },

      escapeHtml(s) {
        if (!s) return '';
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      },

      copySessionId() {
        if (this.currentSessionId) {
          navigator.clipboard.writeText(this.currentSessionId).catch(() => {});
        }
      },

      downloadFile(filename, content, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      },

      async exportSessionsJson() {
        try {
          const f = this.sessionFilter;
          const params = new URLSearchParams();
          if (f.search) params.set('search', f.search);
          if (f.project_id) params.set('project_id', f.project_id);
          if (f.parent_only) params.set('parent_only', '1');
          params.set('limit', '5000');
          params.set('offset', '0');
          const res = await fetch('/api/sessions?' + params.toString());
          if (!res.ok) throw new Error(res.statusText);
          const data = await res.json();
          const date = new Date().toISOString().slice(0, 10);
          this.downloadFile(`opentrace-sessions-${date}.json`, JSON.stringify(data, null, 2), 'application/json');
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        }
      },

      exportSessionJson() {
        if (!this.detail) return;
        const data = {
          session: this.detail,
          messages: this.detailMessages,
          tree: this.detailTree,
          steps: this.detailSteps,
        };
        const id = this.currentSessionId.slice(0, 8);
        this.downloadFile(`opentrace-session-${id}.json`, JSON.stringify(data, null, 2), 'application/json');
      },

      exportSessionMarkdown() {
        if (!this.detail) return;
        const s = this.detail;
        let md = `# ${this.escapeMd(s.title || 'Untitled')}\n\n`;
        md += `**Agent**: ${s.agent || '-'} | **Model**: ${s.model?.id || s.model || '-'} | **Cost**: ${this.fmtCost(s.cost)} | **Duration**: ${this.fmtDuration(this.detailDuration)}\n`;
        md += `**Created**: ${this.fmtTime(s.time_created)}\n\n---\n\n## Messages\n\n`;

        for (const msg of this.detailMessages) {
          const isUser = msg.role === 'user';
          md += `### ${isUser ? '👤 User' : '🤖 Assistant'}\n\n`;

          if (msg.parts) {
            for (const part of msg.parts) {
              const d = part.data || {};
              if (part.type === 'text' && d.text) {
                md += `${d.text}\n\n`;
              } else if (part.type === 'reasoning' && d.text) {
                md += `> ${d.text.replace(/\n/g, '\n> ')}\n\n`;
              } else if (part.type === 'tool') {
                md += `**🔧 Tool: ${d.tool || '?'}** — ${d.state?.status || '?'}\n`;
                if (d.state?.input) md += `- Input:\n\`\`\`json\n${JSON.stringify(d.state.input, null, 2)}\n\`\`\`\n`;
                if (d.state?.output) md += `- Output:\n\`\`\`json\n${JSON.stringify(d.state.output, null, 2)}\n\`\`\`\n`;
                md += '\n';
              } else if (part.type === 'step-start') {
                md += `▶ **Step start**\n\n`;
              } else if (part.type === 'step-finish') {
                md += `■ **Step finish** — reason: ${d.reason || '-'}, cost: ${this.fmtCost(d.cost)}\n\n`;
              } else if (part.type === 'file' && d.filename) {
                md += `📎 File: ${d.filename}\n\n`;
              }
            }
          }
          md += '---\n\n';
        }

        if (s.children_count > 0) {
          md += `*(${s.children_count} sub-agents)*\n`;
        }

        const id = this.currentSessionId.slice(0, 8);
        this.downloadFile(`opentrace-session-${id}.md`, md, 'text/markdown');
      },

      escapeMd(s) {
        if (!s) return '';
        return s.replace(/([#*_[\]`>|\\])/g, '\\$1');
      },

      async loadTraceLogs() {
        this.traceLoading = true;
        try {
          const res = await fetch('/api/trace/logs');
          if (!res.ok) throw new Error(res.statusText);
          const data = await res.json();
          this.traceAvailable = data.available;
          this.traceFiles = data.files || [];
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        } finally {
          this.traceLoading = false;
        }
      },

      async loadTraceDetail(filename) {
        this.traceLoading = true;
        try {
          const params = this.traceFilter ? '?type=' + encodeURIComponent(this.traceFilter) : '';
          const res = await fetch('/api/trace/logs/' + filename + params);
          if (!res.ok) throw new Error(res.statusText);
          const data = await res.json();
          this.traceFile = filename;
          this.traceEvents = data.events || [];
        } catch (e) {
          this.error = this.t('error.load_failed') + ': ' + e.message;
        } finally {
          this.traceLoading = false;
        }
      },
    };
  });

  window.__ot_nav = (id) => {
    const el = document.querySelector('[x-data="app"]');
    if (el) Alpine.$data(el).openDetail(id);
  };
});
