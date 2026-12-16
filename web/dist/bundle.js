(function() {
  const __modules = {};
  const __cache = {};
  function __resolve(fromId, request) {
    if (request.charAt(0) !== '.') throw new Error("Unsupported bare import: " + request + " (from " + fromId + ")");
    const parts = fromId.split('/');
    parts.pop();
    for (const seg of request.split('/')) {
      if (seg === '.' || seg === '') continue;
      if (seg === '..') { parts.pop(); continue; }
      parts.push(seg);
    }
    return parts.join('/');
  }
  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    const fn = __modules[id];
    if (!fn) throw new Error("Module not found: " + id);
    const mod = { exports: {} };
    __cache[id] = mod;
    fn(mod, mod.exports, function(request) { return __require(__resolve(id, request)); });
    return mod.exports;
  }
  __modules["api"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fetchScenarios = fetchScenarios;
exports.selectScenario = selectScenario;
exports.fetchOverview = fetchOverview;
exports.fetchIncidents = fetchIncidents;
exports.fetchIncidentDetail = fetchIncidentDetail;
exports.fetchCapacity = fetchCapacity;
exports.fetchSources = fetchSources;
exports.fetchRules = fetchRules;
async function getJSON(url) {
    const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${text}`);
    }
    return resp.json();
}
async function fetchScenarios() {
    return getJSON('/api/v1/scenarios');
}
async function selectScenario(scenarioId) {
    const resp = await fetch('/api/v1/scenarios/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario_id: scenarioId }),
    });
    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${text}`);
    }
    return resp.json();
}
async function fetchOverview(scenarioId) {
    const q = scenarioId ? `?scenario=${encodeURIComponent(scenarioId)}` : '';
    return getJSON(`/api/v1/overview${q}`);
}
async function fetchIncidents(params) {
    const sp = new URLSearchParams();
    if (params.severity && params.severity !== 'all')
        sp.set('severity', params.severity);
    if (params.category && params.category !== 'all')
        sp.set('category', params.category);
    if (params.q)
        sp.set('q', params.q);
    const qs = sp.toString();
    return getJSON(`/api/v1/incidents${qs ? '?' + qs : ''}`);
}
async function fetchIncidentDetail(id) {
    return getJSON(`/api/v1/incidents/${encodeURIComponent(id)}`);
}
async function fetchCapacity() {
    return getJSON('/api/v1/capacity');
}
async function fetchSources() {
    return getJSON('/api/v1/sources');
}
async function fetchRules() {
    return getJSON('/api/v1/rules');
}

  };
  __modules["App"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.App = App;
exports.renderIncidentsTab = renderIncidentsTab;
exports.renderIncidentDetailTab = renderIncidentDetailTab;
exports.renderCapacityTab = renderCapacityTab;
exports.renderSourcesTab = renderSourcesTab;
exports.renderRulesTab = renderRulesTab;
const jsx_runtime_1 = require("./jsx-runtime");
const SimTimelineView_1 = require("./live/SimTimelineView");
const shell_1 = require("./shell");
const mode_1 = require("./mode");
const theme_1 = require("./theme");
const api_1 = require("./api");
function getInitialQueryParam(name, fallback) {
    try {
        const sp = new URLSearchParams(window.location.search);
        return sp.get(name) || fallback;
    }
    catch {
        return fallback;
    }
}
function App() {
    const initialTab = getInitialQueryParam('tab', 'overview');
    const initialScenarioParam = getInitialQueryParam('scenario', '');
    const [activeTab, setActiveTab] = (0, jsx_runtime_1.useState)(initialTab);
    const [scenarios, setScenarios] = (0, jsx_runtime_1.useState)([]);
    const [selectedScenarioId, setSelectedScenarioId] = (0, jsx_runtime_1.useState)(initialScenarioParam);
    const [overview, setOverview] = (0, jsx_runtime_1.useState)(null);
    const [rulesList, setRulesList] = (0, jsx_runtime_1.useState)([]);
    const [sourcesDetail, setSourcesDetail] = (0, jsx_runtime_1.useState)(null);
    const [selectedIncident, setSelectedIncident] = (0, jsx_runtime_1.useState)(null);
    const [loading, setLoading] = (0, jsx_runtime_1.useState)(true);
    const [errorMsg, setErrorMsg] = (0, jsx_runtime_1.useState)('');
    // Incident list filters
    const [severityFilter, setSeverityFilter] = (0, jsx_runtime_1.useState)('all');
    const [categoryFilter, setCategoryFilter] = (0, jsx_runtime_1.useState)('all');
    const [searchQuery, setSearchQuery] = (0, jsx_runtime_1.useState)('');
    (0, jsx_runtime_1.useEffect)(() => {
        loadAllData(initialScenarioParam);
    }, []);
    async function loadAllData(targetScenario) {
        setLoading(true);
        setErrorMsg('');
        try {
            let ov;
            if (targetScenario) {
                ov = await (0, api_1.selectScenario)(targetScenario);
            }
            else {
                ov = await (0, api_1.fetchOverview)();
            }
            const [scenResp, rulesResp, srcResp] = await Promise.all([
                (0, api_1.fetchScenarios)(),
                (0, api_1.fetchRules)(),
                (0, api_1.fetchSources)(),
            ]);
            setOverview(ov);
            setScenarios(scenResp.scenarios || []);
            setSelectedScenarioId(ov.scenario_id);
            setRulesList(rulesResp.rules || []);
            setSourcesDetail(srcResp);
            if (ov.active_incidents && ov.active_incidents.length > 0) {
                setSelectedIncident(ov.active_incidents[0]);
            }
            else {
                setSelectedIncident(null);
            }
        }
        catch (err) {
            setErrorMsg(err?.message || 'Failed to load cluster diagnostics from backend API.');
        }
        finally {
            setLoading(false);
        }
    }
    async function handleScenarioChange(ev) {
        const target = ev.target;
        const nextId = target.value;
        setSelectedScenarioId(nextId);
        await loadAllData(nextId);
    }
    function openIncidentDetail(inc) {
        setSelectedIncident(inc);
        setActiveTab('incident_detail');
    }
    if (loading && !overview) {
        return ((0, jsx_runtime_1.h)("div", { className: "boot" },
            (0, jsx_runtime_1.h)("div", { className: "card empty-card" },
                (0, jsx_runtime_1.h)("h1", { className: "card-title" }, "Loading the demo\u2026"),
                (0, jsx_runtime_1.h)("p", { className: "muted" }, "Evaluating the recorded cluster snapshot against the deterministic rule registry."))));
    }
    if (errorMsg) {
        return ((0, jsx_runtime_1.h)("div", { className: "boot" },
            (0, jsx_runtime_1.h)("div", { className: "card empty-card" },
                (0, jsx_runtime_1.h)("h1", { className: "card-title" }, "Cannot load the demo"),
                (0, jsx_runtime_1.h)("p", { className: "mono" }, errorMsg),
                (0, jsx_runtime_1.h)("div", { className: "row-gap" },
                    (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: () => loadAllData() }, "Retry")))));
    }
    if (!overview) {
        return (0, jsx_runtime_1.h)("div", { className: "main-container" }, "No cluster snapshot available.");
    }
    const cap = overview.capacity_summary;
    const incidents = overview.active_incidents || [];
    const filteredIncidents = incidents.filter((inc) => {
        if (severityFilter !== 'all' && inc.severity !== severityFilter)
            return false;
        if (categoryFilter !== 'all' && inc.category !== categoryFilter)
            return false;
        if (searchQuery.trim() !== '') {
            const q = searchQuery.toLowerCase();
            const matchTitle = inc.title.toLowerCase().includes(q);
            const matchSummary = inc.summary.toLowerCase().includes(q);
            const matchRule = inc.rule_id.toLowerCase().includes(q);
            const matchRes = (inc.affected_resources || []).some((r) => r.toLowerCase().includes(q));
            if (!matchTitle && !matchSummary && !matchRule && !matchRes)
                return false;
        }
        return true;
    });
    const isSimulated = overview.data_mode === 'simulated_fixture';
    const counts = overview.active_incident_counts || { critical: 0, warning: 0, inconclusive: 0 };
    const nav = [
        {
            label: 'Monitor',
            items: [
                { key: 'overview', label: 'Overview' },
                { key: 'timelines', label: 'Crashes' },
                { key: 'incidents', label: 'Incidents', count: incidents.length || null, tone: counts.critical ? 'critical' : counts.warning ? 'warning' : '', also: ['incident_detail'] },
            ],
        },
        { label: 'Plan', items: [{ key: 'capacity', label: 'Capacity' }] },
        {
            label: 'Setup',
            items: [
                { key: 'sources', label: 'Data sources', count: (overview.sources || []).length },
                { key: 'rules', label: 'Rules', count: rulesList.length },
            ],
        },
    ];
    const pages = {
        overview: ['Overview', (0, jsx_runtime_1.h)("span", null,
                overview.cluster_name,
                " \u00B7 snapshot ",
                (0, jsx_runtime_1.h)("span", { className: "mono" }, overview.collected_at),
                " \u00B7 read-only")],
        timelines: ['Crashes', 'GPU workloads that exited, with their GPU, container and Kubernetes events on one timeline'],
        incidents: ['Incidents', 'What the six deterministic rules found in this scenario'],
        incident_detail: ['Incident detail', null],
        capacity: ['Capacity & utilization', null],
        sources: ['Data sources', null],
        rules: ['Rules', 'Six deterministic rules, evaluated against every snapshot'],
    };
    const [pageTitle, pageSub] = pages[activeTab] || pages.overview;
    return ((0, jsx_runtime_1.h)(shell_1.Shell, { context: (0, jsx_runtime_1.h)("label", { className: "app-scenario" },
            (0, jsx_runtime_1.h)("span", { className: "sr-only" }, "Demo scenario"),
            (0, jsx_runtime_1.h)("select", { className: "input app-select", value: selectedScenarioId, onChange: handleScenarioChange, title: "Pick a recorded demo scenario" }, scenarios.map((s) => ((0, jsx_runtime_1.h)("option", { key: s.id, value: s.id, selected: s.id === selectedScenarioId }, s.name))))), status: (0, jsx_runtime_1.h)("span", { className: 'status-pill ' + (isSimulated ? 'is-demo' : 'is-live'), title: isSimulated
                ? 'Deterministic offline demonstration: zero AI APIs, zero GPU hardware. Every finding comes from explicit rule evaluation.'
                : 'Connected to read-only Kubernetes and Prometheus endpoints.' },
            (0, jsx_runtime_1.h)("span", { className: "status-dot" }),
            isSimulated ? 'Demo data · simulated' : 'Live telemetry'), actions: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            (0, jsx_runtime_1.h)(shell_1.SeverityChip, { critical: counts.critical || 0, warning: counts.warning || 0, inconclusive: counts.inconclusive || 0, onClick: () => setActiveTab('incidents') }),
            (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: () => (0, mode_1.setLive)(true), title: "Switch to live telemetry from this machine and your GPU infrastructure" }, "Go live")), menu: [(0, theme_1.themeMenuItem)(), { label: 'Go live', onClick: () => (0, mode_1.setLive)(true) }], nav: nav, active: activeTab, onNav: (k) => setActiveTab(k), navFooter: (0, jsx_runtime_1.h)("button", { className: "nav-demo", onClick: () => (0, mode_1.setLive)(true) }, "Switch to live data \u2192"), footer: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null, "Simulated offline fixture data. Read-only by construction: GPU Lens never writes to your cluster.") },
        (0, jsx_runtime_1.h)(shell_1.PageHead, { title: pageTitle, sub: pageSub, right: activeTab === 'incident_detail' ? (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => setActiveTab('incidents') }, "Back to incidents") : null }),
        activeTab === 'overview' ? ((0, jsx_runtime_1.h)("div", { className: "stack" },
            (0, jsx_runtime_1.h)("div", { className: "scenario-context-card" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("div", { className: "scenario-name" }, overview.scenario_name),
                    (0, jsx_runtime_1.h)("div", { className: "scenario-desc" }, overview.scenario_description))),
            (0, jsx_runtime_1.h)("div", { className: `health-banner ${overview.fleet_health_status}` },
                (0, jsx_runtime_1.h)("div", { className: "health-line" },
                    (0, jsx_runtime_1.h)("span", { className: `badge ${overview.fleet_health_status}` }, overview.fleet_health_status.replace(/_/g, ' ')),
                    (0, jsx_runtime_1.h)("strong", null, overview.fleet_health_headline))),
            renderOverviewTab(overview, cap, incidents, openIncidentDetail, setActiveTab))) : null,
        activeTab === 'timelines' && (0, jsx_runtime_1.h)(SimTimelineView_1.SimTimelines, { scenarioID: overview.scenario_id || '' }),
        activeTab === 'incidents' &&
            renderIncidentsTab(filteredIncidents, severityFilter, setSeverityFilter, categoryFilter, setCategoryFilter, searchQuery, setSearchQuery, openIncidentDetail),
        activeTab === 'incident_detail' &&
            renderIncidentDetailTab(selectedIncident, incidents, openIncidentDetail),
        activeTab === 'capacity' && renderCapacityTab(cap),
        activeTab === 'sources' && renderSourcesTab(overview, sourcesDetail),
        activeTab === 'rules' && renderRulesTab(rulesList)));
}
function renderOverviewTab(overview, cap, incidents, openIncidentDetail, setActiveTab) {
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "kpi-grid" },
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "GPUs allocatable"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.total_allocatable_gpus,
                    " ",
                    (0, jsx_runtime_1.h)("span", { className: "kpi-of" },
                        "of ",
                        cap.total_capacity_gpus)),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" }, cap.unavailable_hardware_gpus > 0
                    ? `${cap.unavailable_hardware_gpus} GPU(s) de-allocated by device plugin`
                    : '100% of physical GPUs allocatable')),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "GPUs in use"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.total_allocated_gpus,
                    " ",
                    (0, jsx_runtime_1.h)("span", { className: "kpi-of" },
                        "\u00B7 ",
                        cap.total_free_allocatable_gpus,
                        " free")),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    cap.pending_requested_gpus,
                    " requested by pending pods")),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Open incidents"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" }, incidents.length),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    overview.active_incident_counts?.critical || 0,
                    " critical \u00B7 ",
                    overview.active_incident_counts?.warning || 0,
                    " warning \u00B7",
                    ' ',
                    overview.active_incident_counts?.inconclusive || 0,
                    " inconclusive")),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Mean utilization"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" }, cap.cluster_mean_gpu_util_percent !== undefined && cap.cluster_mean_gpu_util_percent !== null
                    ? `${cap.cluster_mean_gpu_util_percent}%`
                    : 'Stale'),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "VRAM",
                    ' ',
                    cap.cluster_mean_fb_used_percent !== undefined && cap.cluster_mean_fb_used_percent !== null
                        ? `${cap.cluster_mean_fb_used_percent}% used`
                        : 'unknown')),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Low-use GPU-hours (<15%)"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.observed_low_util_gpu_hours,
                    " ",
                    (0, jsx_runtime_1.h)("span", { className: "kpi-of" }, "GPU-h")),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "of ",
                    cap.total_observed_allocated_gpu_hours,
                    " mapped GPU-h observed")),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Telemetry"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.telemetry_fresh_gpus,
                    " ",
                    (0, jsx_runtime_1.h)("span", { className: "kpi-of" },
                        "fresh \u00B7 ",
                        cap.telemetry_stale_gpus,
                        " stale")),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" }, cap.unmapped_allocated_gpus > 0
                    ? `${cap.unmapped_allocated_gpus} allocated GPU(s) missing pod labels`
                    : 'All allocated GPUs mapped to pods'))),
        cap.attribution_blind_spot_warning && ((0, jsx_runtime_1.h)("div", { className: "blindspot-box" },
            (0, jsx_runtime_1.h)("strong", null, "Observability Blind Spot Warning:"),
            " ",
            cap.attribution_blind_spot_warning)),
        (0, jsx_runtime_1.h)("div", { className: "section-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                        "Open incidents (",
                        incidents.length,
                        ")"),
                    (0, jsx_runtime_1.h)("button", { className: "link-btn", onClick: () => setActiveTab('incidents') }, "View all")),
                incidents.length === 0 ? ((0, jsx_runtime_1.h)("div", { className: "empty-state" },
                    (0, jsx_runtime_1.h)("strong", null, "Zero Active Incidents"),
                    (0, jsx_runtime_1.h)("p", { style: { marginTop: '4px' } }, "All 6 diagnostic rules evaluated against fresh cluster telemetry with zero threshold violations."))) : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                    (0, jsx_runtime_1.h)("thead", null,
                        (0, jsx_runtime_1.h)("tr", null,
                            (0, jsx_runtime_1.h)("th", null, "Severity"),
                            (0, jsx_runtime_1.h)("th", null, "Rule"),
                            (0, jsx_runtime_1.h)("th", null, "Finding & Summary"),
                            (0, jsx_runtime_1.h)("th", null, "Evidence Strength"),
                            (0, jsx_runtime_1.h)("th", null, "Action"))),
                    (0, jsx_runtime_1.h)("tbody", null, incidents.map((inc) => ((0, jsx_runtime_1.h)("tr", { key: inc.id, className: "incident-row", onClick: () => openIncidentDetail(inc) },
                        (0, jsx_runtime_1.h)("td", null,
                            (0, jsx_runtime_1.h)("span", { className: `badge ${inc.severity}` }, inc.severity),
                            inc.eval_status === 'inconclusive' && ((0, jsx_runtime_1.h)("div", { style: { marginTop: '4px' } },
                                (0, jsx_runtime_1.h)("span", { className: "badge inconclusive" }, "inconclusive")))),
                        (0, jsx_runtime_1.h)("td", { className: "mono nowrap" }, inc.rule_id),
                        (0, jsx_runtime_1.h)("td", null,
                            (0, jsx_runtime_1.h)("div", { style: { fontWeight: 700, color: '#f8fafc' } }, inc.title),
                            (0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)', fontSize: '12px', marginTop: '2px' } }, inc.summary)),
                        (0, jsx_runtime_1.h)("td", null,
                            (0, jsx_runtime_1.h)("span", { className: `badge ${inc.evidence_strength}` }, inc.evidence_strength)),
                        (0, jsx_runtime_1.h)("td", null,
                            (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: (e) => {
                                    e.stopPropagation();
                                    openIncidentDetail(inc);
                                } }, "Inspect"))))))))),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("div", { className: "panel" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                        (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Nodes"),
                        (0, jsx_runtime_1.h)("button", { className: "link-btn", onClick: () => setActiveTab('capacity') }, "Capacity report")),
                    (0, jsx_runtime_1.h)("table", { className: "data-table" },
                        (0, jsx_runtime_1.h)("thead", null,
                            (0, jsx_runtime_1.h)("tr", null,
                                (0, jsx_runtime_1.h)("th", null, "Node"),
                                (0, jsx_runtime_1.h)("th", null, "Cap / Alloc / Used"),
                                (0, jsx_runtime_1.h)("th", null, "Mean Util"),
                                (0, jsx_runtime_1.h)("th", null, "Status"))),
                        (0, jsx_runtime_1.h)("tbody", null, (cap.nodes || []).map((n) => ((0, jsx_runtime_1.h)("tr", { key: n.node_name },
                            (0, jsx_runtime_1.h)("td", null,
                                (0, jsx_runtime_1.h)("div", { className: "mono", style: { fontWeight: 700 } }, n.node_name),
                                (0, jsx_runtime_1.h)("div", { style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, n.gpu_model)),
                            (0, jsx_runtime_1.h)("td", { className: "mono" },
                                n.capacity_gpus,
                                " / ",
                                n.allocatable_gpus,
                                " / ",
                                n.allocated_gpus,
                                n.unavailable_gpus > 0 && ((0, jsx_runtime_1.h)("span", { style: { color: '#fca5a5', display: 'block' } },
                                    "(-",
                                    n.unavailable_gpus,
                                    " unavail)"))),
                            (0, jsx_runtime_1.h)("td", { className: "mono" }, n.mean_gpu_util_percent !== undefined && n.mean_gpu_util_percent !== null
                                ? `${n.mean_gpu_util_percent}%`
                                : 'Stale'),
                            (0, jsx_runtime_1.h)("td", null,
                                (0, jsx_runtime_1.h)("span", { className: `badge ${n.status_note.includes('Healthy') ? 'healthy' : 'warning'}` }, n.status_note)))))))),
                (0, jsx_runtime_1.h)("div", { className: "panel" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                        (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                            "Pending GPU Workloads (",
                            (cap.pending_workloads || []).length,
                            ")")),
                    (cap.pending_workloads || []).length === 0 ? ((0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)', fontSize: '13px' } }, "No pending GPU workloads in queue.")) : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                        (0, jsx_runtime_1.h)("thead", null,
                            (0, jsx_runtime_1.h)("tr", null,
                                (0, jsx_runtime_1.h)("th", null, "Workload Pod"),
                                (0, jsx_runtime_1.h)("th", null, "Req GPUs"),
                                (0, jsx_runtime_1.h)("th", null, "Wait"),
                                (0, jsx_runtime_1.h)("th", null, "Observed Scheduler Reason"))),
                        (0, jsx_runtime_1.h)("tbody", null, (cap.pending_workloads || []).map((pw) => ((0, jsx_runtime_1.h)("tr", { key: `${pw.namespace}/${pw.pod_name}` },
                            (0, jsx_runtime_1.h)("td", { className: "mono" },
                                pw.namespace,
                                "/",
                                pw.pod_name),
                            (0, jsx_runtime_1.h)("td", { className: "mono" }, pw.requested_gpus),
                            (0, jsx_runtime_1.h)("td", { className: "mono" },
                                pw.pending_minutes,
                                "m"),
                            (0, jsx_runtime_1.h)("td", { style: { fontSize: '12px', color: '#fcd34d' } },
                                (0, jsx_runtime_1.h)("strong", null,
                                    pw.observed_reason,
                                    ":"),
                                " ",
                                pw.scheduler_message))))))))))));
}
function renderIncidentsTab(incidents, severityFilter, setSeverityFilter, categoryFilter, setCategoryFilter, searchQuery, setSearchQuery, openIncidentDetail) {
    return ((0, jsx_runtime_1.h)("div", { className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-header" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Searchable & Filterable Incident Queue"),
            (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: 'var(--text-secondary)' } },
                "Showing ",
                incidents.length,
                " incident(s)")),
        (0, jsx_runtime_1.h)("div", { className: "filter-bar" },
            (0, jsx_runtime_1.h)("input", { type: "text", className: "filter-input", placeholder: "Search by pod, GPU UUID, node, XID, or rule ID...", value: searchQuery, onInput: (e) => setSearchQuery(e.target.value) }),
            (0, jsx_runtime_1.h)("select", { className: "filter-select", value: severityFilter, onChange: (e) => setSeverityFilter(e.target.value) },
                (0, jsx_runtime_1.h)("option", { value: "all" }, "All Severities"),
                (0, jsx_runtime_1.h)("option", { value: "critical" }, "Critical Only"),
                (0, jsx_runtime_1.h)("option", { value: "warning" }, "Warning Only"),
                (0, jsx_runtime_1.h)("option", { value: "info" }, "Info Only")),
            (0, jsx_runtime_1.h)("select", { className: "filter-select", value: categoryFilter, onChange: (e) => setCategoryFilter(e.target.value) },
                (0, jsx_runtime_1.h)("option", { value: "all" }, "All Categories"),
                (0, jsx_runtime_1.h)("option", { value: "scheduling" }, "Scheduling (GPU-SCHED-001)"),
                (0, jsx_runtime_1.h)("option", { value: "hardware_health" }, "Hardware Health (GPU-HEALTH-002)"),
                (0, jsx_runtime_1.h)("option", { value: "utilization" }, "Low Utilization (GPU-UTIL-003)"),
                (0, jsx_runtime_1.h)("option", { value: "failure_correlation" }, "Failure Correlation (GPU-CORR-004)"),
                (0, jsx_runtime_1.h)("option", { value: "data_freshness" }, "Data Freshness (GPU-FRESH-005)"),
                (0, jsx_runtime_1.h)("option", { value: "thermal_power_memory" }, "Thermal / Power / Memory (GPU-THERM-006)"))),
        incidents.length === 0 ? ((0, jsx_runtime_1.h)("div", { className: "empty-state" },
            (0, jsx_runtime_1.h)("strong", null, "No Incidents Match Current Filters"),
            (0, jsx_runtime_1.h)("p", { style: { marginTop: '4px' } }, "Try clearing the search filter or selecting another scenario in the top banner."))) : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
            (0, jsx_runtime_1.h)("thead", null,
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("th", null, "Incident ID / Fingerprint"),
                    (0, jsx_runtime_1.h)("th", null, "Severity & Status"),
                    (0, jsx_runtime_1.h)("th", null, "Rule"),
                    (0, jsx_runtime_1.h)("th", null, "Title & Summary"),
                    (0, jsx_runtime_1.h)("th", null, "Evidence Strength"),
                    (0, jsx_runtime_1.h)("th", null, "Occurrences"),
                    (0, jsx_runtime_1.h)("th", null, "Inspect"))),
            (0, jsx_runtime_1.h)("tbody", null, incidents.map((inc) => ((0, jsx_runtime_1.h)("tr", { key: inc.id, className: "incident-row", onClick: () => openIncidentDetail(inc) },
                (0, jsx_runtime_1.h)("td", { className: "mono" },
                    (0, jsx_runtime_1.h)("div", null, inc.id),
                    (0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-muted)', fontSize: '11px' } },
                        "fp:",
                        inc.fingerprint)),
                (0, jsx_runtime_1.h)("td", null,
                    (0, jsx_runtime_1.h)("span", { className: `badge ${inc.severity}` }, inc.severity),
                    (0, jsx_runtime_1.h)("div", { style: { marginTop: '4px' } },
                        (0, jsx_runtime_1.h)("span", { className: `badge ${inc.eval_status}` }, inc.eval_status))),
                (0, jsx_runtime_1.h)("td", { className: "mono nowrap" },
                    (0, jsx_runtime_1.h)("div", null, inc.rule_id),
                    (0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } }, inc.category)),
                (0, jsx_runtime_1.h)("td", null,
                    (0, jsx_runtime_1.h)("div", { style: { fontWeight: 700 } }, inc.title),
                    (0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)', fontSize: '12px', marginTop: '3px' } }, inc.summary),
                    (0, jsx_runtime_1.h)("div", { style: { marginTop: '5px', display: 'flex', gap: '6px', flexWrap: 'wrap' } }, (inc.affected_resources || []).map((r) => ((0, jsx_runtime_1.h)("span", { key: r, className: "mono", style: {
                            background: 'var(--bg-elevated)',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontSize: '11px',
                        } }, r))))),
                (0, jsx_runtime_1.h)("td", null,
                    (0, jsx_runtime_1.h)("span", { className: `badge ${inc.evidence_strength}` }, inc.evidence_strength)),
                (0, jsx_runtime_1.h)("td", { className: "mono" },
                    inc.occurrence_count,
                    "x"),
                (0, jsx_runtime_1.h)("td", null,
                    (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: (e) => {
                            e.stopPropagation();
                            openIncidentDetail(inc);
                        } }, "Open Evidence"))))))))));
}
function renderIncidentDetailTab(selected, allIncidents, onSelect) {
    if (!selected) {
        return ((0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "empty-state" },
                (0, jsx_runtime_1.h)("strong", null, "No Active Incident Selected"),
                (0, jsx_runtime_1.h)("p", { style: { marginTop: '6px' } }, "The currently selected scenario has zero active incidents, or none is selected. Switch to Scenarios 2\u20136 to inspect detailed multi-signal incident reports."))));
    }
    return ((0, jsx_runtime_1.h)("div", null,
        allIncidents.length > 1 && ((0, jsx_runtime_1.h)("div", { className: "panel", style: { padding: '10px 16px' } },
            (0, jsx_runtime_1.h)("div", { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                (0, jsx_runtime_1.h)("span", { style: { fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 } },
                    "Switch Incident in Scenario (",
                    allIncidents.length,
                    "):"),
                allIncidents.map((inc) => ((0, jsx_runtime_1.h)("button", { key: inc.id, className: `btn ${inc.id === selected.id ? 'btn-primary' : ''}`, onClick: () => onSelect(inc) },
                    "[",
                    inc.rule_id,
                    "] ",
                    inc.title.slice(0, 48),
                    "...")))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("div", { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' } },
                        (0, jsx_runtime_1.h)("span", { className: `badge ${selected.severity}` }, selected.severity),
                        (0, jsx_runtime_1.h)("span", { className: `badge ${selected.eval_status}` }, selected.eval_status),
                        (0, jsx_runtime_1.h)("span", { className: `badge ${selected.evidence_strength}` },
                            "Evidence: ",
                            selected.evidence_strength),
                        (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: 'var(--text-secondary)' } },
                            "Rule: ",
                            selected.rule_id,
                            " (",
                            selected.rule_name,
                            ")")),
                    (0, jsx_runtime_1.h)("h2", { style: { fontSize: '18px', fontWeight: 700 } }, selected.title)),
                (0, jsx_runtime_1.h)("div", { className: "mono", style: { textAlign: 'right', fontSize: '12px', color: 'var(--text-secondary)' } },
                    (0, jsx_runtime_1.h)("div", null,
                        "ID: ",
                        selected.id),
                    (0, jsx_runtime_1.h)("div", null,
                        "Fingerprint: ",
                        selected.fingerprint),
                    (0, jsx_runtime_1.h)("div", null,
                        "Occurrences: ",
                        selected.occurrence_count))),
            (0, jsx_runtime_1.h)("p", { style: { fontSize: '14px', color: '#e2e8f0', marginBottom: '12px' } }, selected.summary),
            (0, jsx_runtime_1.h)("div", { className: "disclaimer-box" },
                (0, jsx_runtime_1.h)("strong", null,
                    "Evidence Strength Basis (",
                    selected.evidence_strength.toUpperCase(),
                    "):"),
                ' ',
                selected.evidence_strength_basis,
                selected.inconclusive_reason && ((0, jsx_runtime_1.h)("div", { style: { marginTop: '4px', color: '#e9d5ff' } },
                    (0, jsx_runtime_1.h)("strong", null, "Inconclusive Safeguard:"),
                    " ",
                    selected.inconclusive_reason)))),
        (0, jsx_runtime_1.h)("div", { className: "section-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Observed Facts (Verified Signals)"),
                    (0, jsx_runtime_1.h)("span", { className: "badge healthy" }, "Directly Measured")),
                (0, jsx_runtime_1.h)("ul", { className: "bullet-list" }, (selected.observed_facts || []).map((f, i) => ((0, jsx_runtime_1.h)("li", { key: i }, f)))),
                (0, jsx_runtime_1.h)("div", { className: "panel-header", style: { marginTop: '18px' } },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Possible Explanations (Hypotheses to Verify \u2014 Not Proven Causation)"),
                    (0, jsx_runtime_1.h)("span", { className: "badge info" }, "Hypotheses")),
                (0, jsx_runtime_1.h)("ul", { className: "bullet-list" }, (selected.possible_causes || []).map((c, i) => ((0, jsx_runtime_1.h)("li", { key: i }, c))))),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                        "Supporting Evidence (",
                        (selected.supporting_evidence || []).length,
                        ")")),
                (selected.supporting_evidence || []).map((ev, i) => ((0, jsx_runtime_1.h)("div", { key: i, className: "evidence-box supporting" },
                    (0, jsx_runtime_1.h)("div", { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
                        (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: '#fca5a5', fontWeight: 700 } },
                            "[",
                            ev.kind,
                            "] ",
                            ev.object_ref,
                            " ",
                            ev.metric_name ? `· ${ev.metric_name}` : ''),
                        (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: 'var(--text-secondary)' } }, ev.observed_at)),
                    (0, jsx_runtime_1.h)("div", { style: { marginTop: '4px', fontWeight: 600 } }, ev.summary),
                    (0, jsx_runtime_1.h)("div", { className: "mono", style: { marginTop: '3px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                        "Observed Value: ",
                        ev.value,
                        " ",
                        ev.threshold ? `| Rule Threshold: ${ev.threshold}` : '')))),
                (0, jsx_runtime_1.h)("div", { className: "panel-header", style: { marginTop: '16px' } },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                        "Contradicting & Contextual Evidence (",
                        (selected.contradicting_evidence || []).length,
                        ")")),
                (selected.contradicting_evidence || []).length === 0 ? ((0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)', fontSize: '12.5px' } }, "No contradicting signals observed for this incident.")) : ((selected.contradicting_evidence || []).map((ev, i) => ((0, jsx_runtime_1.h)("div", { key: i, className: `evidence-box ${ev.polarity}` },
                    (0, jsx_runtime_1.h)("div", { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
                        (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: '#6ee7b7', fontWeight: 700 } },
                            "[",
                            ev.polarity.toUpperCase(),
                            "] ",
                            ev.object_ref,
                            ' ',
                            ev.metric_name ? `· ${ev.metric_name}` : ''),
                        (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: 'var(--text-secondary)' } }, ev.observed_at)),
                    (0, jsx_runtime_1.h)("div", { style: { marginTop: '4px', fontWeight: 600 } }, ev.summary),
                    (0, jsx_runtime_1.h)("div", { className: "mono", style: { marginTop: '3px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                        "Value: ",
                        ev.value))))))),
        (0, jsx_runtime_1.h)("div", { className: "section-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Correlated Multi-Signal Timeline")),
                (selected.timeline || []).length === 0 ? ((0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)' } }, "No discrete timeline transitions recorded.")) : ((0, jsx_runtime_1.h)("div", { className: "timeline-list" }, (selected.timeline || []).map((t, i) => ((0, jsx_runtime_1.h)("div", { key: i, className: "timeline-item" },
                    (0, jsx_runtime_1.h)("span", { className: "mono", style: { color: 'var(--text-secondary)' } }, t.timestamp),
                    (0, jsx_runtime_1.h)("span", { className: `badge ${t.severity}` }, t.layer),
                    (0, jsx_runtime_1.h)("div", null,
                        (0, jsx_runtime_1.h)("strong", { className: "mono" }, t.event_type),
                        " (",
                        t.object_ref,
                        "): ",
                        t.summary))))))),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Recommended Engineering Next Checks")),
                (0, jsx_runtime_1.h)("ul", { className: "bullet-list" }, (selected.suggested_checks || []).map((chk, i) => ((0, jsx_runtime_1.h)("li", { key: i }, chk)))),
                (0, jsx_runtime_1.h)("div", { className: "panel-header", style: { marginTop: '18px' } },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Affected Infrastructure Resources")),
                (0, jsx_runtime_1.h)("div", { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, (selected.affected_resources || []).map((res) => ((0, jsx_runtime_1.h)("span", { key: res, className: "mono", style: {
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-strong)',
                        padding: '4px 10px',
                        borderRadius: '5px',
                    } }, res))))))));
}
function renderCapacityTab(cap) {
    const history = cap.historical_utilization || [];
    const meth = cap.methodology || {};
    return ((0, jsx_runtime_1.h)("div", null,
        cap.attribution_blind_spot_warning && ((0, jsx_runtime_1.h)("div", { className: "blindspot-box" },
            (0, jsx_runtime_1.h)("strong", null, "Telemetry Attribution Blind Spot:"),
            " ",
            cap.attribution_blind_spot_warning)),
        (0, jsx_runtime_1.h)("div", { className: "kpi-grid" },
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Physical / Allocatable GPUs"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.total_capacity_gpus,
                    " / ",
                    cap.total_allocatable_gpus),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "Unavailable Hardware GPUs: ",
                    cap.unavailable_hardware_gpus)),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Allocated / Free Allocatable"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.total_allocated_gpus,
                    " / ",
                    cap.total_free_allocatable_gpus),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "Pending Queue Requests: ",
                    cap.pending_requested_gpus,
                    " GPUs")),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Observed Allocated GPU-Hours"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" },
                    cap.total_observed_allocated_gpu_hours,
                    " GPU-h"),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "Below ",
                    meth.util_threshold_percent,
                    "% SM threshold: ",
                    (0, jsx_runtime_1.h)("strong", null,
                        cap.observed_low_util_gpu_hours,
                        " GPU-h"))),
            (0, jsx_runtime_1.h)("div", { className: "kpi-card" },
                (0, jsx_runtime_1.h)("div", { className: "kpi-label" }, "Illustrative Sample Cost Est."),
                (0, jsx_runtime_1.h)("div", { className: "kpi-value" }, cap.optional_low_util_sample_cost_usd !== undefined && cap.optional_low_util_sample_cost_usd !== null
                    ? `$${cap.optional_low_util_sample_cost_usd.toFixed(2)}`
                    : 'Disabled'),
                (0, jsx_runtime_1.h)("div", { className: "kpi-sub" },
                    "Sample rate: $",
                    meth.optional_sample_hourly_rate_usd?.toFixed(2) || '0.00',
                    "/GPU-h (Estimate only \u2014 NOT realized savings)"))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                    "Historical Cluster GPU Utilization vs. Framebuffer VRAM Residency (",
                    history.length,
                    " time-series buckets)"),
                (0, jsx_runtime_1.h)("span", { className: "mono", style: { fontSize: '12px', color: 'var(--text-secondary)' } }, "Blue = Mean SM Compute Util (%) \u00B7 Emerald = Mean Framebuffer VRAM Used (%)")),
            history.length < 3 ? ((0, jsx_runtime_1.h)("div", { className: "empty-state" },
                (0, jsx_runtime_1.h)("strong", null, "Insufficient Historical Samples for Chart Rendering"),
                (0, jsx_runtime_1.h)("p", { style: { marginTop: '4px' } }, "GPU Lens renders historical charts only when at least 3 fresh time-series buckets exist."))) : (renderUtilizationSVGChart(history, meth.util_threshold_percent || 15))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" },
                    "Persistently Low-Utilization Allocation Windows (",
                    (cap.low_utilization_workloads || []).length,
                    ")"),
                (0, jsx_runtime_1.h)("span", { className: "badge info" },
                    "Threshold < ",
                    meth.util_threshold_percent,
                    "% over >= ",
                    meth.min_window_minutes,
                    "m")),
            (cap.low_utilization_workloads || []).length === 0 ? ((0, jsx_runtime_1.h)("div", { className: "empty-state" },
                (0, jsx_runtime_1.h)("strong", null, "No Persistently Low-Utilization Workloads Observed"),
                (0, jsx_runtime_1.h)("p", { style: { marginTop: '4px' } },
                    "All mapped running workloads either exceed the ",
                    meth.util_threshold_percent,
                    "% SM compute threshold or lack complete pod attribution labels."))) : ((0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("table", { className: "data-table" },
                    (0, jsx_runtime_1.h)("thead", null,
                        (0, jsx_runtime_1.h)("tr", null,
                            (0, jsx_runtime_1.h)("th", null, "Workload Pod & Owner"),
                            (0, jsx_runtime_1.h)("th", null, "Node & GPUs"),
                            (0, jsx_runtime_1.h)("th", null, "Window & Samples"),
                            (0, jsx_runtime_1.h)("th", null, "SM Compute Util"),
                            (0, jsx_runtime_1.h)("th", null, "Mem Copy & VRAM Used"),
                            (0, jsx_runtime_1.h)("th", null, "Low-Util GPU-Hours"),
                            (0, jsx_runtime_1.h)("th", null, "Workload Context & Follow-Up Checklist"))),
                    (0, jsx_runtime_1.h)("tbody", null, (cap.low_utilization_workloads || []).map((w) => ((0, jsx_runtime_1.h)("tr", { key: `${w.namespace}/${w.pod_name}` },
                        (0, jsx_runtime_1.h)("td", null,
                            (0, jsx_runtime_1.h)("div", { className: "mono", style: { fontWeight: 700 } },
                                w.namespace,
                                "/",
                                w.pod_name),
                            (0, jsx_runtime_1.h)("div", { style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, w.owner_ref)),
                        (0, jsx_runtime_1.h)("td", { className: "mono" },
                            (0, jsx_runtime_1.h)("div", null, w.node_name),
                            (0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                                w.allocated_gpus,
                                " GPU(s): ",
                                (w.assigned_gpu_uuids || []).join(', '))),
                        (0, jsx_runtime_1.h)("td", { className: "mono" },
                            (0, jsx_runtime_1.h)("div", null,
                                w.observation_window_minutes,
                                " min"),
                            (0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                                w.sample_count,
                                " samples (last: ",
                                w.last_data_update,
                                ")")),
                        (0, jsx_runtime_1.h)("td", { className: "mono" },
                            (0, jsx_runtime_1.h)("strong", { style: { color: '#fcd34d' } },
                                w.mean_gpu_util_percent,
                                "% mean"),
                            (0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                                "min ",
                                w.min_gpu_util_percent,
                                "% / max ",
                                w.max_gpu_util_percent,
                                "%")),
                        (0, jsx_runtime_1.h)("td", { className: "mono" },
                            (0, jsx_runtime_1.h)("div", null,
                                "VRAM: ",
                                w.mean_fb_used_mib,
                                " MiB (",
                                w.mean_fb_used_percent,
                                "%)"),
                            (0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                                "MemCopy: ",
                                w.mean_mem_copy_util_percent,
                                "%")),
                        (0, jsx_runtime_1.h)("td", { className: "mono" },
                            (0, jsx_runtime_1.h)("div", null,
                                w.low_util_gpu_hours,
                                " GPU-h"),
                            w.optional_sample_cost_estimate_usd !== undefined && ((0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                                "Sample est: $",
                                w.optional_sample_cost_estimate_usd.toFixed(2)))),
                        (0, jsx_runtime_1.h)("td", { style: { maxWidth: '380px' } },
                            (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600, fontSize: '12px', color: '#fde68a', marginBottom: '4px' } }, w.workload_context_note),
                            (0, jsx_runtime_1.h)("ul", { className: "bullet-list", style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, (w.follow_up_checklist || []).map((item, idx) => ((0, jsx_runtime_1.h)("li", { key: idx }, item)))))))))))),
            (0, jsx_runtime_1.h)("div", { className: "disclaimer-box" },
                (0, jsx_runtime_1.h)("strong", null, "Non-Waste Engineering Policy:"),
                " ",
                meth.non_waste_disclaimer)),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Transparent Capacity & Low-Utilization Calculation Methodology")),
            (0, jsx_runtime_1.h)("p", { className: "mono", style: { marginBottom: '10px', color: '#7dd3fc' } }, meth.formula_summary),
            (0, jsx_runtime_1.h)("ul", { className: "bullet-list", style: { marginBottom: '10px' } }, (meth.step_by_step_calculation || []).map((s, i) => ((0, jsx_runtime_1.h)("li", { key: i }, s)))),
            (0, jsx_runtime_1.h)("p", { style: { fontSize: '12.5px', color: 'var(--text-secondary)' } },
                (0, jsx_runtime_1.h)("strong", null, "Unmapped Telemetry Policy:"),
                " ",
                meth.missing_mapping_policy),
            meth.optional_cost_estimate_label && ((0, jsx_runtime_1.h)("p", { style: { fontSize: '12.5px', color: '#fcd34d', marginTop: '6px' } },
                (0, jsx_runtime_1.h)("strong", null, "Sample Rate Estimate Notice:"),
                " ",
                meth.optional_cost_estimate_label)))));
}
function renderUtilizationSVGChart(points, threshold) {
    const width = 920;
    const height = 210;
    const padL = 48;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const xFor = (idx) => points.length <= 1 ? padL : padL + (idx / (points.length - 1)) * plotW;
    const yFor = (pct) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;
    const utilPath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.mean_gpu_util_percent).toFixed(1)}`)
        .join(' ');
    const fbPath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.mean_fb_used_percent).toFixed(1)}`)
        .join(' ');
    const threshY = yFor(threshold);
    return ((0, jsx_runtime_1.h)("div", { style: { overflowX: 'auto' } },
        (0, jsx_runtime_1.h)("svg", { viewBox: `0 0 ${width} ${height}`, style: { width: '100%', maxHeight: '230px' } },
            [0, 25, 50, 75, 100].map((v) => {
                const y = yFor(v);
                return ((0, jsx_runtime_1.h)("g", { key: v },
                    (0, jsx_runtime_1.h)("line", { x1: padL, y1: y, x2: width - padR, y2: y, stroke: "#1e293b", strokeWidth: "1" }),
                    (0, jsx_runtime_1.h)("text", { x: padL - 8, y: y + 4, textAnchor: "end", fill: "#64748b", fontSize: "10" },
                        v,
                        "%")));
            }),
            (0, jsx_runtime_1.h)("line", { x1: padL, y1: threshY, x2: width - padR, y2: threshY, stroke: "#f59e0b", strokeDasharray: "4 4", strokeWidth: "1.2" }),
            (0, jsx_runtime_1.h)("text", { x: width - padR - 4, y: threshY - 5, textAnchor: "end", fill: "#f59e0b", fontSize: "10" },
                "Low-Util Review Threshold (",
                threshold,
                "%)"),
            (0, jsx_runtime_1.h)("path", { d: fbPath, fill: "none", stroke: "#10b981", strokeWidth: "2.2" }),
            (0, jsx_runtime_1.h)("path", { d: utilPath, fill: "none", stroke: "#38bdf8", strokeWidth: "2.5" }),
            points.map((p, i) => ((0, jsx_runtime_1.h)("g", { key: i },
                (0, jsx_runtime_1.h)("circle", { cx: xFor(i), cy: yFor(p.mean_gpu_util_percent), r: "3.2", fill: "#38bdf8" }),
                (0, jsx_runtime_1.h)("circle", { cx: xFor(i), cy: yFor(p.mean_fb_used_percent), r: "2.8", fill: "#10b981" }),
                (i === 0 || i === points.length - 1 || i % 2 === 0) && ((0, jsx_runtime_1.h)("text", { x: xFor(i), y: height - 10, textAnchor: "middle", fill: "#94a3b8", fontSize: "10" },
                    p.timestamp.slice(11, 16),
                    "Z"))))))));
}
function renderSourcesTab(overview, sourcesDetail) {
    const sources = overview.sources || [];
    const mappings = sourcesDetail?.metric_mappings || {};
    const exported = sourcesDetail?.exported_metrics || {};
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Configured Telemetry & Cluster State Sources"),
                (0, jsx_runtime_1.h)("span", { className: "badge healthy" }, "Read-Only Transport Enforced")),
            (0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "Source Name & ID"),
                        (0, jsx_runtime_1.h)("th", null, "Kind / Mode"),
                        (0, jsx_runtime_1.h)("th", null, "Endpoint"),
                        (0, jsx_runtime_1.h)("th", null, "Availability & Freshness"),
                        (0, jsx_runtime_1.h)("th", null, "Exported Metrics"),
                        (0, jsx_runtime_1.h)("th", null, "Notes & Errors"))),
                (0, jsx_runtime_1.h)("tbody", null, sources.map((s) => ((0, jsx_runtime_1.h)("tr", { key: s.id },
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("div", { style: { fontWeight: 700 } }, s.name),
                        (0, jsx_runtime_1.h)("div", { className: "mono", style: { color: 'var(--text-secondary)', fontSize: '11.5px' } }, s.id)),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("span", { className: "badge info" }, s.kind),
                        ' ',
                        (0, jsx_runtime_1.h)("span", { className: "badge contextual" }, s.mode)),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, s.endpoint),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("span", { className: `badge ${s.available && !s.is_stale ? 'healthy' : 'critical'}` }, s.available && !s.is_stale ? 'Available & Fresh' : 'Stale / Unavailable'),
                        (0, jsx_runtime_1.h)("div", { className: "mono", style: { fontSize: '11.5px', marginTop: '4px', color: 'var(--text-secondary)' } },
                            "Last success: ",
                            s.last_success_at,
                            " (",
                            s.staleness_seconds,
                            "s ago)")),
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        (0, jsx_runtime_1.h)("div", null,
                            "Required: ",
                            s.exported_required_count),
                        (0, jsx_runtime_1.h)("div", null,
                            "Optional: ",
                            s.exported_optional_count),
                        (s.missing_optional || []).length > 0 && ((0, jsx_runtime_1.h)("div", { style: { fontSize: '11px', color: 'var(--text-secondary)' } },
                            "Unexported optional: ",
                            (s.missing_optional || []).join(', ')))),
                    (0, jsx_runtime_1.h)("td", { style: { maxWidth: '340px', fontSize: '12px' } },
                        s.last_error && ((0, jsx_runtime_1.h)("div", { className: "mono", style: { color: '#fca5a5', marginBottom: '4px' } },
                            "Error: ",
                            s.last_error)),
                        (0, jsx_runtime_1.h)("div", { style: { color: 'var(--text-secondary)' } }, s.notes)))))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Configurable DCGM Exporter Metric & Label Mappings")),
            (0, jsx_runtime_1.h)("div", { className: "section-grid-2" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("h4", { style: { marginBottom: '8px', color: '#7dd3fc' } }, "Active Metric Field Mappings"),
                    (0, jsx_runtime_1.h)("table", { className: "data-table" },
                        (0, jsx_runtime_1.h)("thead", null,
                            (0, jsx_runtime_1.h)("tr", null,
                                (0, jsx_runtime_1.h)("th", null, "Canonical Signal"),
                                (0, jsx_runtime_1.h)("th", null, "Configured Prometheus / DCGM Name"),
                                (0, jsx_runtime_1.h)("th", null, "Exported in Snapshot"))),
                        (0, jsx_runtime_1.h)("tbody", null, Object.entries(mappings)
                            .filter(([k]) => k.endsWith('_metric'))
                            .map(([k, v]) => {
                            const metricName = String(v);
                            const isPresent = Boolean(exported[metricName]);
                            return ((0, jsx_runtime_1.h)("tr", { key: k },
                                (0, jsx_runtime_1.h)("td", { className: "mono" }, k),
                                (0, jsx_runtime_1.h)("td", { className: "mono" }, metricName),
                                (0, jsx_runtime_1.h)("td", null,
                                    (0, jsx_runtime_1.h)("span", { className: `badge ${isPresent ? 'healthy' : 'info'}` }, isPresent ? 'Exported' : 'Optional / Not Exported'))));
                        })))),
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("h4", { style: { marginBottom: '8px', color: '#7dd3fc' } }, "Label Resolution Priority"),
                    (0, jsx_runtime_1.h)("p", { style: { fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '10px' } },
                        "Supports both standard ",
                        (0, jsx_runtime_1.h)("span", { className: "mono" }, "dcgm-exporter --kubernetes"),
                        " labels and legacy",
                        ' ',
                        (0, jsx_runtime_1.h)("span", { className: "mono" }, "--use-old-namespace"),
                        " conventions:"),
                    (0, jsx_runtime_1.h)("ul", { className: "bullet-list mono", style: { fontSize: '12px' } },
                        (0, jsx_runtime_1.h)("li", null,
                            "GPU UUID Labels: ",
                            (mappings.uuid_label_candidates || []).join(', ')),
                        (0, jsx_runtime_1.h)("li", null,
                            "Node Hostname Labels: ",
                            (mappings.node_name_label_candidates || []).join(', ')),
                        (0, jsx_runtime_1.h)("li", null,
                            "Pod Name Labels: ",
                            (mappings.pod_name_label_candidates || []).join(', ')),
                        (0, jsx_runtime_1.h)("li", null,
                            "Pod Namespace Labels: ",
                            (mappings.namespace_label_candidates || []).join(', ')),
                        (0, jsx_runtime_1.h)("li", null,
                            "Container Name Labels: ",
                            (mappings.container_label_candidates || []).join(', '))))))));
}
function renderRulesTab(rulesList) {
    return ((0, jsx_runtime_1.h)("div", null, rulesList.map((r) => ((0, jsx_runtime_1.h)("div", { key: r.id, className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-header" },
            (0, jsx_runtime_1.h)("div", { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
                (0, jsx_runtime_1.h)("span", { className: "mono", style: { fontWeight: 800, fontSize: '15px', color: '#7dd3fc' } }, r.id),
                (0, jsx_runtime_1.h)("span", { className: "panel-title" }, r.name),
                (0, jsx_runtime_1.h)("span", { className: `badge ${r.default_severity}` },
                    "Default: ",
                    r.default_severity),
                (0, jsx_runtime_1.h)("span", { className: "badge info" }, r.category))),
        (0, jsx_runtime_1.h)("p", { style: { marginBottom: '12px', color: '#e2e8f0' } }, r.description),
        (0, jsx_runtime_1.h)("div", { className: "section-grid-2" },
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("h4", { style: { fontSize: '12.5px', color: '#93c5fd', marginBottom: '6px' } }, "Configurable Thresholds & Observation Windows"),
                (0, jsx_runtime_1.h)("table", { className: "data-table" },
                    (0, jsx_runtime_1.h)("thead", null,
                        (0, jsx_runtime_1.h)("tr", null,
                            (0, jsx_runtime_1.h)("th", null, "Parameter"),
                            (0, jsx_runtime_1.h)("th", null, "Active Value"),
                            (0, jsx_runtime_1.h)("th", null, "Purpose"))),
                    (0, jsx_runtime_1.h)("tbody", null, (r.thresholds || []).map((t) => ((0, jsx_runtime_1.h)("tr", { key: t.key },
                        (0, jsx_runtime_1.h)("td", { className: "mono" }, t.key),
                        (0, jsx_runtime_1.h)("td", { className: "mono", style: { fontWeight: 700 } },
                            t.value,
                            " ",
                            t.unit),
                        (0, jsx_runtime_1.h)("td", { style: { fontSize: '12px', color: 'var(--text-secondary)' } }, t.description))))))),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("h4", { style: { fontSize: '12.5px', color: '#93c5fd', marginBottom: '6px' } }, "Required & Optional Input Signals"),
                (0, jsx_runtime_1.h)("div", { style: { marginBottom: '8px', fontSize: '12.5px' } },
                    (0, jsx_runtime_1.h)("strong", null, "Required:"),
                    ' ',
                    (0, jsx_runtime_1.h)("span", { className: "mono" }, (r.required_signals || []).join(', '))),
                (r.optional_signals || []).length > 0 && ((0, jsx_runtime_1.h)("div", { style: { marginBottom: '8px', fontSize: '12.5px' } },
                    (0, jsx_runtime_1.h)("strong", null, "Optional (used when exported):"),
                    ' ',
                    (0, jsx_runtime_1.h)("span", { className: "mono" }, (r.optional_signals || []).join(', ')))),
                (0, jsx_runtime_1.h)("h4", { style: { fontSize: '12.5px', color: '#fcd34d', marginTop: '10px', marginBottom: '4px' } }, "Suppression & Inconclusive Safeguards"),
                (0, jsx_runtime_1.h)("ul", { className: "bullet-list", style: { fontSize: '12px', color: 'var(--text-secondary)' } },
                    (r.suppression_conditions || []).map((c, idx) => ((0, jsx_runtime_1.h)("li", { key: `sup-${idx}` },
                        (0, jsx_runtime_1.h)("strong", null, "Suppressed when:"),
                        " ",
                        c))),
                    (r.inconclusive_conditions || []).map((c, idx) => ((0, jsx_runtime_1.h)("li", { key: `inc-${idx}` },
                        (0, jsx_runtime_1.h)("strong", null, "Inconclusive when:"),
                        " ",
                        c)))))))))));
}

  };
  __modules["jsx-runtime"] = function(module, exports, require) {
"use strict";
// Lightweight JSX + Hooks runtime for offline compilation in air-gapped environments.
// Allows authoring standard TypeScript + TSX components with `useState`, `useEffect`, `useRef` and `useMemo`.
//
// Rendering model: every render expands the component tree into plain host nodes (elements + text) and then
// patches the existing DOM in place. Elements are reused across renders, so keyboard focus, text selection,
// scroll offsets and CSS transitions survive a re-render — a requirement for the live telemetry console, which
// re-renders every few seconds. Hook state is scoped to each mounted component instance.
Object.defineProperty(exports, "__esModule", { value: true });
exports.Fragment = void 0;
exports.h = h;
exports.useState = useState;
exports.useRef = useRef;
exports.useMemo = useMemo;
exports.useEffect = useEffect;
exports.requestRender = requestRender;
exports.mountApp = mountApp;
exports.Fragment = '__FRAGMENT__';
function h(tag, props, ...children) {
    return {
        tag,
        props: props || {},
        children,
    };
}
const instances = new Map();
let currentInstance = null;
let renderCounter = 0;
let rootFactory = null;
let rootContainer = null;
let renderScheduled = false;
let rendering = false;
function hookSlot() {
    if (!currentInstance) {
        throw new Error('Hooks can only be called while a component is rendering.');
    }
    return { inst: currentInstance, idx: currentInstance.hookIndex++ };
}
function useState(initial) {
    const { inst, idx } = hookSlot();
    if (inst.hooks.length <= idx) {
        inst.hooks[idx] = initial;
    }
    const setState = (next) => {
        const prev = inst.hooks[idx];
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (resolved !== prev) {
            inst.hooks[idx] = resolved;
            if (inst.alive)
                scheduleRender();
        }
    };
    return [inst.hooks[idx], setState];
}
function useRef(initial) {
    const { inst, idx } = hookSlot();
    if (inst.hooks.length <= idx) {
        inst.hooks[idx] = { current: initial };
    }
    return inst.hooks[idx];
}
function useMemo(factory, deps) {
    const { inst, idx } = hookSlot();
    const slot = inst.hooks[idx];
    if (slot && slot.deps.length === deps.length && !deps.some((d, i) => d !== slot.deps[i])) {
        return slot.value;
    }
    const value = factory();
    inst.hooks[idx] = { deps, value };
    return value;
}
// Runs `effect` after the render in which `deps` changed (or after every render when `deps` is omitted).
// A function returned by `effect` is used as cleanup before the next run and when the component unmounts.
function useEffect(effect, deps) {
    const { inst, idx } = hookSlot();
    let slot = inst.hooks[idx];
    if (!slot) {
        slot = { deps: undefined, cleanup: undefined, hasRun: false };
        inst.hooks[idx] = slot;
    }
    const prevDeps = slot.deps;
    let changed = true;
    if (slot.hasRun && deps && prevDeps && deps.length === prevDeps.length) {
        changed = deps.some((d, i) => d !== prevDeps[i]);
    }
    if (changed) {
        slot.deps = deps;
        slot.hasRun = true;
        const target = slot;
        setTimeout(() => {
            if (!inst.alive)
                return;
            runCleanup(target);
            const result = effect();
            target.cleanup = typeof result === 'function' ? result : undefined;
        }, 0);
    }
}
function runCleanup(slot) {
    if (slot.cleanup) {
        const fn = slot.cleanup;
        slot.cleanup = undefined;
        try {
            fn();
        }
        catch (err) {
            console.error('effect cleanup failed', err);
        }
    }
}
function unmountInstance(inst) {
    inst.alive = false;
    for (const slot of inst.hooks) {
        if (slot && typeof slot === 'object' && 'hasRun' in slot && 'cleanup' in slot) {
            runCleanup(slot);
        }
    }
}
function scheduleRender() {
    if (renderScheduled)
        return;
    renderScheduled = true;
    Promise.resolve().then(() => {
        renderScheduled = false;
        performRender();
    });
}
// Lets non-component code (for example a polling data store) ask for a re-render after it mutated its state.
function requestRender() {
    scheduleRender();
}
// ---------------------------------------------------------------------------------------------
// Expansion: component tree -> host tree
// ---------------------------------------------------------------------------------------------
const EL = 0;
const TEXT = 1;
const NO_PROPS = {};
const NO_CHILDREN = [];
function textNode(text) {
    return { kind: TEXT, tag: '', props: NO_PROPS, children: NO_CHILDREN, key: undefined, text, svg: false, dom: null };
}
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
    'svg', 'path', 'line', 'rect', 'circle', 'ellipse', 'g', 'text', 'tspan', 'polyline', 'polygon', 'defs',
    'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'use', 'symbol', 'marker',
]);
const SVG_ATTR_MAP = {
    viewBox: 'viewBox',
    strokeWidth: 'stroke-width',
    strokeDasharray: 'stroke-dasharray',
    strokeDashoffset: 'stroke-dashoffset',
    strokeLinecap: 'stroke-linecap',
    strokeLinejoin: 'stroke-linejoin',
    strokeOpacity: 'stroke-opacity',
    fillOpacity: 'fill-opacity',
    textAnchor: 'text-anchor',
    dominantBaseline: 'dominant-baseline',
    fontSize: 'font-size',
    fontWeight: 'font-weight',
    fontFamily: 'font-family',
    clipPath: 'clip-path',
    stopColor: 'stop-color',
    stopOpacity: 'stop-opacity',
    vectorEffect: 'vector-effect',
    pointerEvents: 'pointer-events',
};
function childPathSegment(child, index) {
    if (child && typeof child === 'object' && !Array.isArray(child) && child.props && child.props.key != null) {
        return 'k:' + String(child.props.key);
    }
    return String(index);
}
function expand(child, path, out, isSvg) {
    if (child === null || child === undefined || child === false || child === true) {
        out.push(textNode(''));
        return;
    }
    if (typeof child === 'string' || typeof child === 'number') {
        out.push(textNode(String(child)));
        return;
    }
    if (Array.isArray(child)) {
        for (let i = 0; i < child.length; i++) {
            expand(child[i], path + '/' + childPathSegment(child[i], i), out, isSvg);
        }
        return;
    }
    if (child.tag === exports.Fragment) {
        for (let i = 0; i < child.children.length; i++) {
            expand(child.children[i], path + '/' + childPathSegment(child.children[i], i), out, isSvg);
        }
        return;
    }
    if (typeof child.tag === 'function') {
        const fn = child.tag;
        let inst = instances.get(path);
        if (!inst || inst.fn !== fn) {
            if (inst)
                unmountInstance(inst);
            inst = { fn, hooks: [], hookIndex: 0, seenInRender: 0, alive: true };
            instances.set(path, inst);
        }
        inst.seenInRender = renderCounter;
        inst.hookIndex = 0;
        const outer = currentInstance;
        currentInstance = inst;
        let rendered;
        try {
            rendered = fn({ ...child.props, children: child.children });
        }
        catch (err) {
            // Contain the failure to this component so the rest of the console (and its state) keeps working.
            console.error(`render failed in <${fn.name || 'component'}>`, err);
            rendered = renderErrorTree(err, fn.name);
        }
        finally {
            currentInstance = outer;
        }
        expand(rendered, path + '>', out, isSvg);
        return;
    }
    const tag = String(child.tag);
    const svg = isSvg || SVG_TAGS.has(tag);
    const node = {
        kind: EL,
        tag,
        props: child.props || NO_PROPS,
        children: [],
        key: child.props ? child.props.key : undefined,
        text: '',
        svg,
        dom: null,
    };
    const childSvg = svg && tag !== 'foreignObject';
    for (let i = 0; i < child.children.length; i++) {
        expand(child.children[i], path + '/' + childPathSegment(child.children[i], i), node.children, childSvg);
    }
    out.push(node);
}
function handlersOf(el) {
    const anyEl = el;
    if (!anyEl.__glHandlers)
        anyEl.__glHandlers = {};
    return anyEl.__glHandlers;
}
function setHandler(el, evName, fn) {
    const map = handlersOf(el);
    if (!(evName in map)) {
        el.addEventListener(evName, (ev) => {
            const current = handlersOf(el)[evName];
            if (current)
                current.call(el, ev);
        });
    }
    map[evName] = fn;
}
function isHandlerProp(key, value) {
    return key.length > 2 && key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110 && typeof value === 'function';
}
function applyProp(el, key, value, svg, isUpdate) {
    if (key === 'ref')
        return;
    if (key === 'className') {
        el.setAttribute('class', String(value));
    }
    else if (key === 'style' && typeof value === 'object') {
        Object.assign(el.style, value);
    }
    else if (isHandlerProp(key, value)) {
        setHandler(el, key.slice(2).toLowerCase(), value);
    }
    else if (!svg && key === 'value' && 'value' in el) {
        const str = String(value);
        const control = el;
        if (!isUpdate || control.value !== str)
            control.value = str;
        if (el.getAttribute('value') !== str)
            el.setAttribute('value', str);
    }
    else if (!svg && key === 'selected' && value === true) {
        el.selected = true;
        el.setAttribute('selected', 'selected');
    }
    else if (!svg && key === 'checked' && 'checked' in el) {
        el.checked = Boolean(value);
        if (value)
            el.setAttribute('checked', 'checked');
        else
            el.removeAttribute('checked');
    }
    else {
        const attrName = svg && SVG_ATTR_MAP[key] ? SVG_ATTR_MAP[key] : key;
        const str = String(value);
        if (!isUpdate || el.getAttribute(attrName) !== str)
            el.setAttribute(attrName, str);
    }
}
function removeProp(el, key, oldValue, svg) {
    if (key === 'ref')
        return;
    if (key === 'className') {
        el.removeAttribute('class');
    }
    else if (key === 'style' && typeof oldValue === 'object') {
        el.removeAttribute('style');
    }
    else if (isHandlerProp(key, oldValue)) {
        setHandler(el, key.slice(2).toLowerCase(), undefined);
    }
    else if (!svg && key === 'selected') {
        el.selected = false;
        el.removeAttribute('selected');
    }
    else if (!svg && key === 'checked' && 'checked' in el) {
        el.checked = false;
        el.removeAttribute('checked');
    }
    else {
        el.removeAttribute(svg && SVG_ATTR_MAP[key] ? SVG_ATTR_MAP[key] : key);
    }
}
function isAbsent(v) {
    return v === undefined || v === null || v === false;
}
function createDom(node) {
    if (node.kind === TEXT) {
        return document.createTextNode(node.text);
    }
    const el = node.svg ? document.createElementNS(SVG_NS, node.tag) : document.createElement(node.tag);
    for (const k in node.props) {
        const v = node.props[k];
        if (isAbsent(v))
            continue;
        applyProp(el, k, v, node.svg, false);
    }
    patchChildren(el, NO_CHILDREN, node.children);
    finishElement(el, node);
    return el;
}
function finishElement(el, node) {
    if (node.tag === 'select' && node.props.value !== undefined) {
        const str = String(node.props.value);
        if (el.value !== str)
            el.value = str;
    }
    if (typeof node.props.ref === 'function') {
        node.props.ref(el);
    }
}
function patchProps(el, oldProps, newProps, svg) {
    for (const k in oldProps) {
        if (isAbsent(oldProps[k]))
            continue;
        if (!(k in newProps) || isAbsent(newProps[k])) {
            removeProp(el, k, oldProps[k], svg);
        }
    }
    for (const k in newProps) {
        const nv = newProps[k];
        if (isAbsent(nv))
            continue;
        const ov = oldProps[k];
        if (k === 'style' && typeof nv === 'object') {
            const style = el.style;
            if (ov && typeof ov === 'object') {
                for (const sk in ov) {
                    if (!(sk in nv))
                        style[sk] = '';
                }
                for (const sk in nv) {
                    if (ov[sk] !== nv[sk])
                        style[sk] = nv[sk];
                }
            }
            else {
                Object.assign(style, nv);
            }
            continue;
        }
        if (isHandlerProp(k, nv)) {
            if (ov !== nv)
                setHandler(el, k.slice(2).toLowerCase(), nv);
            continue;
        }
        if (ov === nv && k !== 'value' && k !== 'checked' && k !== 'selected')
            continue;
        applyProp(el, k, nv, svg, true);
    }
}
function sameKind(a, b) {
    return a.kind === b.kind && a.tag === b.tag && a.svg === b.svg;
}
function patchChildren(parent, oldKids, newKids) {
    let keyed = null;
    for (let i = 0; i < oldKids.length; i++) {
        const o = oldKids[i];
        if (o.kind === EL && o.key != null) {
            if (!keyed)
                keyed = new Map();
            if (!keyed.has(o.key))
                keyed.set(o.key, o);
        }
    }
    const matches = new Array(newKids.length);
    let used = null;
    for (let i = 0; i < newKids.length; i++) {
        const n = newKids[i];
        let match = null;
        if (keyed && n.kind === EL && n.key != null) {
            const cand = keyed.get(n.key);
            if (cand && sameKind(cand, n) && !(used && used.has(cand)))
                match = cand;
        }
        if (!match && i < oldKids.length) {
            const cand = oldKids[i];
            const keyCompatible = cand.kind === TEXT || cand.key == null || cand.key === n.key;
            if (keyCompatible && sameKind(cand, n) && !(used && used.has(cand)))
                match = cand;
        }
        if (match) {
            if (!used)
                used = new Set();
            used.add(match);
        }
        matches[i] = match;
    }
    for (let i = 0; i < oldKids.length; i++) {
        const o = oldKids[i];
        if (!(used && used.has(o)) && o.dom && o.dom.parentNode === parent) {
            parent.removeChild(o.dom);
        }
    }
    let cursor = parent.firstChild;
    for (let i = 0; i < newKids.length; i++) {
        const n = newKids[i];
        const m = matches[i];
        let dom;
        if (m && m.dom) {
            dom = m.dom;
            n.dom = dom;
            if (n.kind === TEXT) {
                if (m.text !== n.text)
                    dom.nodeValue = n.text;
            }
            else {
                patchProps(dom, m.props, n.props, n.svg);
                patchChildren(dom, m.children, n.children);
                finishElement(dom, n);
            }
        }
        else {
            dom = createDom(n);
            n.dom = dom;
        }
        if (dom === cursor) {
            cursor = cursor.nextSibling;
        }
        else {
            parent.insertBefore(dom, cursor);
        }
    }
}
// ---------------------------------------------------------------------------------------------
// Root render loop
// ---------------------------------------------------------------------------------------------
let previousTree = [];
function renderErrorTree(err, where) {
    const message = err && err.message ? String(err.message) : String(err);
    return h('div', { className: 'main-container' }, h('div', { className: 'panel', style: { borderColor: 'var(--status-critical)' } }, h('div', { className: 'panel-title', style: { color: '#fca5a5' } }, where ? `Console Render Error in ${where}` : 'Console Render Error'), h('p', { className: 'mono', style: { marginTop: '8px' } }, message), h('p', { style: { marginTop: '8px', color: 'var(--text-secondary)' } }, 'Reload the page to retry. The backend keeps running.')));
}
function performRender() {
    if (!rootContainer || !rootFactory || rendering)
        return;
    rendering = true;
    try {
        renderCounter++;
        let next = [];
        try {
            expand(rootFactory(), 'r', next, false);
        }
        catch (err) {
            console.error('render failed', err);
            currentInstance = null;
            next = [];
            expand(renderErrorTree(err), 'error', next, false);
        }
        for (const [path, inst] of instances) {
            if (inst.seenInRender !== renderCounter) {
                unmountInstance(inst);
                instances.delete(path);
            }
        }
        patchChildren(rootContainer, previousTree, next);
        previousTree = next;
    }
    finally {
        rendering = false;
    }
}
function mountApp(factory, container) {
    rootFactory = factory;
    rootContainer = container;
    container.innerHTML = '';
    previousTree = [];
    performRender();
}

  };
  __modules["live/api"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fetchBurn = exports.fetchLicense = exports.fetchTimeline = exports.testAlerts = exports.saveThresholds = exports.saveLiveConfig = exports.recheckLive = exports.stopLive = exports.startLive = void 0;
exports.fetchLiveState = fetchLiveState;
exports.fetchFleet = fetchFleet;
exports.fetchTimelines = fetchTimelines;
exports.exportPostmortem = exportPostmortem;
async function request(method, path, body) {
    const init = { method, headers: { Accept: 'application/json' }, cache: 'no-store' };
    if (method === 'POST') {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body || {});
    }
    const resp = await fetch(path, init);
    const text = await resp.text();
    if (!resp.ok) {
        let msg = text;
        try {
            msg = JSON.parse(text).error || text;
        }
        catch {
            /* keep raw text */
        }
        throw new Error(msg || `HTTP ${resp.status}`);
    }
    return JSON.parse(text);
}
function fetchLiveState(since, activitySince) {
    return request('GET', `/api/v1/live/state?since=${since}&activity_since=${activitySince}`);
}
const startLive = (intervalSeconds) => request('POST', '/api/v1/live/start', intervalSeconds ? { interval_seconds: intervalSeconds } : {});
exports.startLive = startLive;
const stopLive = () => request('POST', '/api/v1/live/stop');
exports.stopLive = stopLive;
const recheckLive = () => request('POST', '/api/v1/live/recheck');
exports.recheckLive = recheckLive;
const saveLiveConfig = (patch) => request('POST', '/api/v1/live/config', patch);
exports.saveLiveConfig = saveLiveConfig;
const saveThresholds = (overrides, reset) => request('POST', '/api/v1/live/thresholds', reset ? { reset: true } : { overrides: overrides || {} });
exports.saveThresholds = saveThresholds;
const testAlerts = () => request('POST', '/api/v1/live/alerts/test');
exports.testAlerts = testAlerts;
async function fetchFleet() {
    const resp = await fetch('/api/v1/fleet', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!resp.ok)
        return null;
    return (await resp.json());
}
// ---------------------------------------------------------------------------------------------
// Crash timeline, licence and burn.
//
// These are fetched separately from /api/v1/live/state on purpose: the console polls that payload every
// couple of seconds, and these change rarely. The crash feed is loaded when the tab is opened and
// refreshed on a slower cadence (see store.ts).
// ---------------------------------------------------------------------------------------------
async function getJSON(path) {
    const resp = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    const text = await resp.text();
    if (!resp.ok) {
        let msg = text;
        try {
            msg = JSON.parse(text).error || text;
        }
        catch {
            /* keep raw text */
        }
        const err = new Error(msg || `HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
    }
    return JSON.parse(text);
}
function fetchTimelines(params) {
    const q = new URLSearchParams();
    if (params.namespace)
        q.set('namespace', params.namespace);
    if (params.node)
        q.set('node', params.node);
    if (params.root_cause)
        q.set('root_cause', params.root_cause);
    if (params.since)
        q.set('since', params.since);
    if (params.limit)
        q.set('limit', String(params.limit));
    const qs = q.toString();
    return getJSON('/api/v1/live/timelines' + (qs ? '?' + qs : ''));
}
const fetchTimeline = (id) => getJSON(`/api/v1/live/timelines/${encodeURIComponent(id)}`);
exports.fetchTimeline = fetchTimeline;
const fetchLicense = () => getJSON('/api/v1/live/license');
exports.fetchLicense = fetchLicense;
const fetchBurn = () => getJSON('/api/v1/live/burn');
exports.fetchBurn = fetchBurn;
/** Downloads a postmortem. Returns an error message, or '' on success. */
async function exportPostmortem(id, format) {
    const path = `/api/v1/live/timelines/${encodeURIComponent(id)}/export?format=${format}`;
    const resp = await fetch(path, { cache: 'no-store' });
    const text = await resp.text();
    if (!resp.ok) {
        try {
            return JSON.parse(text).error || `HTTP ${resp.status}`;
        }
        catch {
            return text || `HTTP ${resp.status}`;
        }
    }
    const name = `gpulens-postmortem-${id}.${format === 'json' ? 'json' : 'md'}`;
    const mime = format === 'json' ? 'application/json' : 'text/markdown';
    const blob = new Blob([text], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return '';
}

  };
  __modules["live/crashview"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rootCauseKind = rootCauseKind;
exports.money = money;
exports.isCrashEvent = isCrashEvent;
exports.CrashCard = CrashCard;
exports.Swimlane = Swimlane;
exports.CrashDetail = CrashDetail;
// Crash timeline building blocks shared by the live console (TimelineView) and the simulation (SimTimelineView).
//
// Two conventions are load-bearing here:
//
//  1. Every list row and every expandable event carries a stable `key`. The JSX runtime keys component hook
//     state by position in the tree unless a key is present (see childPathSegment in jsx-runtime), so without
//     one an expanded detail row would jump to a different event the moment a filter changes.
//
//  2. Times are drawn with the precision the pipeline really has (ADR-007). An event found by a scrape is marked
//     "≈" in the table, gets a shaded error bar on the swimlane, and the footnote under the chart states the
//     bound per source ("GPU ±5 s, Kubernetes ±15 s"). The bound is said once per crash, not on every row, but
//     it is never dropped: each "≈" cell also carries it in its tooltip.
const jsx_runtime_1 = require("../jsx-runtime");
const ui_1 = require("./ui");
/** Maps a root cause to one of the existing status tokens, so both themes keep working. */
function rootCauseKind(rc) {
    switch (rc) {
        case 'gpu_hardware_fault':
            return 'critical';
        case 'container_oom_killed':
            return 'warning';
        case 'kubernetes_eviction_or_node_failure':
            return 'blindspot';
        default:
            return 'info';
    }
}
function money(v, currency = 'USD') {
    if (v === null || v === undefined)
        return '—';
    return (currency === 'USD' ? '$' : '') + v.toFixed(2);
}
const SOURCE_LABEL = { gpu: 'GPU', container: 'Container', kubernetes: 'Kubernetes' };
function bounded(ev) {
    return ev.precision === 'poll_bounded' && ev.uncertainty_seconds >= 1;
}
function offsetSeconds(ev, crashISO) {
    return (Date.parse(ev.occurred_at) - Date.parse(crashISO)) / 1000;
}
/** "−4m 12s", "+11s", "−1h 05m". */
function fmtOffset(sec) {
    const mag = Math.abs(sec);
    const sign = sec > 0 ? '+' : '−';
    if (mag < 1)
        return '0';
    if (mag < 60)
        return `${sign}${Math.round(mag)}s`;
    if (mag < 3600) {
        const m = Math.floor(mag / 60);
        const s = Math.round(mag - m * 60);
        return s ? `${sign}${m}m ${s}s` : `${sign}${m}m`;
    }
    const hh = Math.floor(mag / 3600);
    const mm = Math.round((mag - hh * 3600) / 60);
    return `${sign}${hh}h ${String(mm).padStart(2, '0')}m`;
}
function isCrashEvent(ev, crashISO) {
    return ev.source === 'container' && Math.abs(offsetSeconds(ev, crashISO)) < 1;
}
function offsetLabel(ev, crashISO) {
    if (isCrashEvent(ev, crashISO))
        return '0 · crash';
    const body = fmtOffset(offsetSeconds(ev, crashISO));
    return bounded(ev) ? '≈ ' + body : body;
}
// ---------------------------------------------------------------------------------------------
// Crash list
// ---------------------------------------------------------------------------------------------
function CrashCard(props) {
    const t = props.row;
    return ((0, jsx_runtime_1.h)("button", { className: 'crash-item' + (props.selected ? ' is-selected' : ''), onClick: props.onSelect, "aria-pressed": props.selected ? 'true' : 'false', title: `${t.namespace}/${t.pod} — ${t.root_cause_label}` },
        (0, jsx_runtime_1.h)("span", { className: "crash-item-top" },
            (0, jsx_runtime_1.h)(ui_1.Badge, { kind: rootCauseKind(t.likely_root_cause) }, t.root_cause_label),
            (0, jsx_runtime_1.h)("span", { className: "crash-item-time" }, (0, ui_1.clock)(t.crash_time))),
        (0, jsx_runtime_1.h)("span", { className: "crash-item-pod" }, t.pod),
        (0, jsx_runtime_1.h)("span", { className: "crash-item-foot" },
            (0, jsx_runtime_1.h)("span", null,
                t.namespace,
                t.node ? ' · ' + t.node : ''),
            (0, jsx_runtime_1.h)("span", { className: "crash-item-cost", title: t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? 'No hourly rate is configured for this GPU model' : 'Estimated cost of the lost run' }, t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? '—' : '≈ ' + money(t.estimated_wasted_cost_usd, props.currency))),
        t.exit_code !== null && t.exit_code !== undefined || t.anchor === 'stall' || t.has_coverage_gaps ? ((0, jsx_runtime_1.h)("span", { className: "crash-item-chips" },
            t.exit_code !== null && t.exit_code !== undefined ? (0, jsx_runtime_1.h)("span", { className: "chip chip-exit" },
                "exit ",
                t.exit_code) : null,
            t.anchor === 'stall' ? (0, jsx_runtime_1.h)("span", { className: "chip" }, "stall") : null,
            t.has_coverage_gaps ? (0, jsx_runtime_1.h)("span", { className: "chip chip-gap", title: "Part of this window was not observed" }, "partial") : null)) : null));
}
// ---------------------------------------------------------------------------------------------
// Swimlane: one lane per layer, one shared time axis, a line at the crash
// ---------------------------------------------------------------------------------------------
const LANES = [
    ['gpu', 'GPU'],
    ['container', 'Container'],
    ['kubernetes', 'Kubernetes'],
];
const STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
function niceStep(range) {
    for (const s of STEPS)
        if (range / s <= 7)
            return s;
    return STEPS[STEPS.length - 1];
}
function fmtTick(sec) {
    if (Math.abs(sec) < 0.5)
        return 'crash';
    const sign = sec > 0 ? '+' : '−';
    const mag = Math.abs(sec);
    if (mag < 60)
        return `${sign}${mag}s`;
    if (mag < 3600)
        return `${sign}${+(mag / 60).toFixed(1)}m`;
    return `${sign}${+(mag / 3600).toFixed(1)}h`;
}
function fmtSpan(sec) {
    const mag = Math.abs(sec);
    if (mag < 60)
        return `${Math.round(mag)} s`;
    if (mag < 3600)
        return `${+(mag / 60).toFixed(1)} min`;
    return `${+(mag / 3600).toFixed(1)} h`;
}
const SEV_RANK = { critical: 2, warning: 1, info: 0 };
/** Labels past this point of the track are drawn to the left of their marker so they stay inside it. */
const RIGHT_ANCHOR_PCT = 72;
/** Estimated label width per character, in % of the track, plus a little air. Generous on purpose. */
const CHAR_PCT = 1.0;
const LABEL_PAD = 1.5;
function labelSpan(text, firstPct, lastPct) {
    const w = text.length * CHAR_PCT;
    return firstPct > RIGHT_ANCHOR_PCT ? [lastPct - w, lastPct] : [firstPct, firstPct + w];
}
/** Merges labels whose estimated spans would overlap, whichever side of their marker they are drawn on. */
function groupLabels(marks) {
    const out = [];
    for (const m of marks) {
        const g = out.length ? out[out.length - 1] : null;
        if (g) {
            const prev = labelSpan(labelText(g), g.firstPct, g.lastPct);
            const mine = labelSpan(m.ev.code, m.pct, m.pct);
            if (mine[0] < prev[1] + LABEL_PAD && mine[1] > prev[0] - LABEL_PAD) {
                if (g.codes.indexOf(m.ev.code) < 0)
                    g.codes.push(m.ev.code);
                g.lastPct = m.pct;
                if ((SEV_RANK[m.ev.severity] || 0) > (SEV_RANK[g.sev] || 0))
                    g.sev = m.ev.severity;
                continue;
            }
        }
        out.push({ codes: [m.ev.code], firstPct: m.pct, lastPct: m.pct, sev: m.ev.severity });
    }
    return out;
}
function labelText(g) {
    return g.codes.length > 3 ? `${g.codes.slice(0, 2).join(' · ')} +${g.codes.length - 2}` : g.codes.join(' · ');
}
function Swimlane(props) {
    const t = props.t;
    const evs = t.events || [];
    if (evs.length === 0)
        return null;
    const crashISO = t.crash_time;
    let lo = -60;
    let hi = 30;
    for (const ev of evs) {
        const o = offsetSeconds(ev, crashISO);
        const u = bounded(ev) ? ev.uncertainty_seconds : 0;
        lo = Math.min(lo, o - u);
        hi = Math.max(hi, o + u);
    }
    const step = niceStep(hi - lo);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    if (hi <= 0)
        hi = step;
    const span = hi - lo;
    const pct = (s) => ((s - lo) / span) * 100;
    const ticks = [];
    for (let s = lo; s <= hi + 1e-6; s += step)
        ticks.push(s);
    if (ticks.indexOf(0) < 0)
        ticks.push(0);
    return ((0, jsx_runtime_1.h)("div", { className: "swimlane", role: "img", "aria-label": `Crash timeline chart: ${evs.length} events across GPU, container and Kubernetes, from ${fmtSpan(lo)} before to ${fmtSpan(hi)} after the crash` },
        (0, jsx_runtime_1.h)("div", { className: "sl-labels", "aria-hidden": "true" },
            LANES.map(([k, label]) => (0, jsx_runtime_1.h)("div", { className: "sl-lane-label", key: k }, label)),
            (0, jsx_runtime_1.h)("div", { className: "sl-axis-spacer" })),
        (0, jsx_runtime_1.h)("div", { className: "sl-track" },
            LANES.map(([k]) => {
                const marks = evs
                    .filter((ev) => ev.source === k)
                    .map((ev) => {
                    const off = offsetSeconds(ev, crashISO);
                    return { ev, off, pct: pct(off), crash: isCrashEvent(ev, crashISO) };
                })
                    .sort((a, b) => a.pct - b.pct);
                const groups = groupLabels(marks);
                return ((0, jsx_runtime_1.h)("div", { className: "sl-lane", key: k },
                    marks.map((m) => {
                        const u = bounded(m.ev) ? m.ev.uncertainty_seconds : 0;
                        return ((0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, { key: m.ev.id },
                            u > 0 ? ((0, jsx_runtime_1.h)("span", { className: 'sl-err sev-' + m.ev.severity, style: { left: pct(m.off - u) + '%', width: Math.max(0.6, pct(m.off + u) - pct(m.off - u)) + '%' } })) : null,
                            (0, jsx_runtime_1.h)("span", { className: 'sl-dot sev-' + m.ev.severity + (m.crash ? ' sl-dot-crash' : ''), style: { left: m.pct + '%' }, title: `${m.ev.code} · ${(0, ui_1.clock)(m.ev.occurred_at)}${u > 0 ? ` (±${Math.round(u)} s)` : ''} · ${m.ev.summary}` })));
                    }),
                    groups.map((g, i) => {
                        const right = g.firstPct > RIGHT_ANCHOR_PCT;
                        const style = right ? { right: Math.max(0, 100 - g.lastPct) + '%' } : { left: g.firstPct + '%' };
                        return ((0, jsx_runtime_1.h)("span", { key: 'lbl' + i, className: 'sl-label sev-' + g.sev + (right ? ' sl-label-right' : ''), style: style }, labelText(g)));
                    })));
            }),
            (0, jsx_runtime_1.h)("div", { className: "sl-axis" }, ticks.map((s, i) => {
                const first = i === 0;
                const last = s === hi;
                const cls = 'sl-tick' + (s === 0 ? ' sl-tick-crash' : '') + (first ? ' sl-tick-first' : last ? ' sl-tick-last' : '');
                return (0, jsx_runtime_1.h)("span", { key: 't' + s, className: cls, style: first ? { left: '0%' } : last ? { right: '0%' } : { left: pct(s) + '%' } }, fmtTick(s));
            })),
            (0, jsx_runtime_1.h)("span", { className: "sl-crashline", style: { left: pct(0) + '%' }, "aria-hidden": "true" }))));
}
/** "Times marked ≈ were found by polling: GPU ±5 s, Kubernetes ±15 s." */
function precisionNote(evs) {
    const worst = {};
    for (const ev of evs) {
        if (!bounded(ev))
            continue;
        worst[ev.source] = Math.max(worst[ev.source] || 0, ev.uncertainty_seconds);
    }
    const parts = LANES.filter(([k]) => worst[k]).map(([k, label]) => `${label} ±${Math.round(worst[k])} s`);
    if (parts.length === 0)
        return 'Every time here came straight from its source, so none is approximate.';
    return `Times marked ≈ were found by polling, so they are known only to within ${parts.join(', ')}. The shaded bars on the chart show that range.`;
}
// ---------------------------------------------------------------------------------------------
// Event table
// ---------------------------------------------------------------------------------------------
function EventRow(props) {
    const [open, setOpen] = (0, jsx_runtime_1.useState)(false);
    const ev = props.ev;
    const crash = isCrashEvent(ev, props.crashISO);
    const details = ev.details || {};
    const keys = Object.keys(details).sort();
    const u = bounded(ev) ? Math.round(ev.uncertainty_seconds) : 0;
    return ((0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
        (0, jsx_runtime_1.h)("tr", { className: 'ev-row' + (crash ? ' ev-crash' : '') },
            (0, jsx_runtime_1.h)("td", { className: "ev-when", title: u ? `Found by a scrape: known only to within ±${u} s` : 'Exact time reported by the source' }, offsetLabel(ev, props.crashISO)),
            (0, jsx_runtime_1.h)("td", { className: "ev-clock", title: `occurred ${ev.occurred_at} · observed ${ev.observed_at}` }, (0, ui_1.clock)(ev.occurred_at)),
            (0, jsx_runtime_1.h)("td", null,
                (0, jsx_runtime_1.h)("span", { className: 'src-chip src-' + ev.source + (ev.severity === 'critical' ? ' is-critical' : '') }, SOURCE_LABEL[ev.source] || ev.source)),
            (0, jsx_runtime_1.h)("td", { className: "ev-what" },
                (0, jsx_runtime_1.h)("code", { className: 'ev-code sev-' + ev.severity }, ev.code),
                (0, jsx_runtime_1.h)("span", null, ev.summary)),
            (0, jsx_runtime_1.h)("td", { className: "ev-more" }, keys.length > 0 ? ((0, jsx_runtime_1.h)("button", { className: "link-btn", "aria-expanded": open ? 'true' : 'false', onClick: () => setOpen(!open) }, open ? 'Hide' : 'Details')) : null)),
        open ? ((0, jsx_runtime_1.h)("tr", { className: "ev-detail" },
            (0, jsx_runtime_1.h)("td", { colSpan: 5 },
                (0, jsx_runtime_1.h)("table", { className: "tl-detail-table" },
                    (0, jsx_runtime_1.h)("tbody", null,
                        keys.map((k) => ((0, jsx_runtime_1.h)("tr", { key: k },
                            (0, jsx_runtime_1.h)("th", null, k),
                            (0, jsx_runtime_1.h)("td", null, details[k])))),
                        (0, jsx_runtime_1.h)("tr", { key: "__observed" },
                            (0, jsx_runtime_1.h)("th", null, "observed_at"),
                            (0, jsx_runtime_1.h)("td", null, ev.observed_at)),
                        (0, jsx_runtime_1.h)("tr", { key: "__precision" },
                            (0, jsx_runtime_1.h)("th", null, "precision"),
                            (0, jsx_runtime_1.h)("td", null,
                                ev.precision,
                                u ? ` (±${u} s)` : ''))))))) : null));
}
// ---------------------------------------------------------------------------------------------
// Detail pane
// ---------------------------------------------------------------------------------------------
function CrashDetail(props) {
    const t = props.t;
    const evs = t.events || [];
    const kind = rootCauseKind(t.likely_root_cause);
    const gpus = t.gpu_count > 0 ? `${t.gpu_count}× ${t.gpu_model || 'GPU'}` : 'GPU not attributed';
    return ((0, jsx_runtime_1.h)("section", { className: "crash-detail" },
        (0, jsx_runtime_1.h)("div", { className: "crash-head" },
            (0, jsx_runtime_1.h)("div", { className: "crash-head-text" },
                (0, jsx_runtime_1.h)("h2", { className: "crash-title" },
                    (0, jsx_runtime_1.h)("span", { className: "muted" },
                        t.namespace,
                        "/"),
                    t.pod,
                    t.container ? (0, jsx_runtime_1.h)("span", { className: "muted" },
                        " \u00B7 ",
                        t.container) : null),
                (0, jsx_runtime_1.h)("p", { className: "crash-sub" },
                    t.owner_kind ? `${t.owner_kind} ${t.owner_name} · ` : '',
                    t.node || 'node unknown',
                    " \u00B7 ",
                    gpus,
                    t.gpu_uuids && t.gpu_uuids.length ? ` (${t.gpu_uuids.join(', ')})` : '',
                    t.restart_count > 0 ? ` · ${t.restart_count} restart${t.restart_count === 1 ? '' : 's'}` : '')),
            props.actions ? (0, jsx_runtime_1.h)("div", { className: "crash-actions" }, props.actions) : null),
        (0, jsx_runtime_1.h)("div", { className: 'verdict verdict-' + kind },
            (0, jsx_runtime_1.h)("div", { className: "verdict-line" },
                (0, jsx_runtime_1.h)("span", { className: "verdict-label" }, t.root_cause_label),
                (0, jsx_runtime_1.h)("span", { className: "verdict-strength", title: "Evidence strength, not a probability (see ADR-002)" },
                    "Evidence: ",
                    t.root_cause_confidence),
                t.root_cause_rule_ref ? (0, jsx_runtime_1.h)("code", { className: "verdict-rule" }, t.root_cause_rule_ref) : null),
            (0, jsx_runtime_1.h)("p", { className: "verdict-basis" }, t.root_cause_basis)),
        (0, jsx_runtime_1.h)("div", { className: "facts" },
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("span", null, "Started"),
                (0, jsx_runtime_1.h)("strong", null, (0, ui_1.clock)(t.started_at))),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("span", null, "Crashed"),
                (0, jsx_runtime_1.h)("strong", null, (0, ui_1.clock)(t.crash_time))),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("span", null, "Ran for"),
                (0, jsx_runtime_1.h)("strong", null, (0, ui_1.duration)(t.run_seconds))),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("span", null, "Exit"),
                (0, jsx_runtime_1.h)("strong", null,
                    t.exit_code === null || t.exit_code === undefined ? '—' : t.exit_code,
                    t.termination_reason ? ` (${t.termination_reason})` : '')),
            (0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)("span", null, "Lost run, est."),
                (0, jsx_runtime_1.h)("strong", { title: t.cost_basis || 'No hourly rate is configured for this GPU model' }, t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? 'unknown' : '≈ ' + money(t.estimated_wasted_cost_usd, props.currency)))),
        t.coverage_gaps && t.coverage_gaps.length > 0 ? ((0, jsx_runtime_1.h)("details", { className: "note note-gap" },
            (0, jsx_runtime_1.h)("summary", null,
                "This timeline may be incomplete: ",
                t.coverage_gaps.length,
                " gap",
                t.coverage_gaps.length === 1 ? '' : 's',
                " in the telemetry"),
            (0, jsx_runtime_1.h)("ul", null, t.coverage_gaps.map((g, i) => (0, jsx_runtime_1.h)("li", { key: 'gap' + i }, g))))) : null,
        evs.length > 0 ? ((0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            (0, jsx_runtime_1.h)("div", { className: "crash-section" },
                (0, jsx_runtime_1.h)("h3", null, "Timeline"),
                (0, jsx_runtime_1.h)(Swimlane, { t: t }),
                (0, jsx_runtime_1.h)("p", { className: "crash-footnote" }, precisionNote(evs))),
            (0, jsx_runtime_1.h)("div", { className: "table-scroll" },
                (0, jsx_runtime_1.h)("table", { className: "ev-table" },
                    (0, jsx_runtime_1.h)("thead", null,
                        (0, jsx_runtime_1.h)("tr", null,
                            (0, jsx_runtime_1.h)("th", { scope: "col", style: { width: '15%' } }, "When"),
                            (0, jsx_runtime_1.h)("th", { scope: "col", style: { width: '12%' } }, "Clock"),
                            (0, jsx_runtime_1.h)("th", { scope: "col", style: { width: '14%' } }, "Source"),
                            (0, jsx_runtime_1.h)("th", { scope: "col" }, "What happened"),
                            (0, jsx_runtime_1.h)("th", { scope: "col", style: { width: '9%' } },
                                (0, jsx_runtime_1.h)("span", { className: "sr-only" }, "Details")))),
                    (0, jsx_runtime_1.h)("tbody", null, evs.map((ev) => (0, jsx_runtime_1.h)(EventRow, { key: ev.id, ev: ev, crashISO: t.crash_time }))))))) : ((0, jsx_runtime_1.h)("p", { className: "muted crash-section" }, "No correlated events were recorded in this window."))));
}

  };
  __modules["live/finops"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BurnStrip = BurnStrip;
exports.PlanBadge = PlanBadge;
exports.renderLicensePanel = renderLicensePanel;
// FinOps money layer: the burn KPI strip and the licence drawer.
//
// Honesty rules the existing capacity calculator already follows, kept here:
//   - "estimate" stays on the tile, not buried in a tooltip.
//   - A GPU with no configured rate is counted and named, never costed as zero.
//   - Reserved or owned hardware has no marginal cost when idle; the strip says so.
const jsx_runtime_1 = require("../jsx-runtime");
const store = require("./store");
const store_1 = require("./store");
function money(v, currency = 'USD') {
    if (v === null || v === undefined)
        return '—';
    return (currency === 'USD' ? '$' : '') + v.toFixed(2);
}
/** The GPU burn & waste KPI strip, shown on Overview and Capacity. */
function BurnStrip(props) {
    const [openCard, setOpenCard] = (0, jsx_runtime_1.useState)(false);
    const b = props.burn;
    if (!b || !b.enabled)
        return null;
    const cur = b.currency || 'USD';
    const models = b.rate_card ? Object.keys(b.rate_card).sort() : [];
    return ((0, jsx_runtime_1.h)("div", { className: "burn-strip" },
        (0, jsx_runtime_1.h)("div", { className: "burn-tile" },
            (0, jsx_runtime_1.h)("span", { className: "burn-label" },
                "Idle GPU burn ",
                (0, jsx_runtime_1.h)("em", null, "(estimate)")),
            (0, jsx_runtime_1.h)("strong", { className: "burn-value" },
                money(b.idle_burn_per_hour, cur),
                (0, jsx_runtime_1.h)("small", null, "/hr")),
            (0, jsx_runtime_1.h)("span", { className: "burn-sub" },
                money(b.idle_burn_per_month, cur),
                "/mo projected \u00B7 ",
                b.idle_gpus,
                " of ",
                b.allocated_gpus,
                " allocated GPU(s)")),
        (0, jsx_runtime_1.h)("div", { className: "burn-tile" },
            (0, jsx_runtime_1.h)("span", { className: "burn-label" },
                "Crashed run waste ",
                (0, jsx_runtime_1.h)("em", null, "(estimate)")),
            (0, jsx_runtime_1.h)("strong", { className: "burn-value" }, money(b.crashed_run_waste_usd, cur)),
            (0, jsx_runtime_1.h)("span", { className: "burn-sub" },
                b.crashed_runs_counted,
                " crash(es) in ",
                Math.round(b.crash_window_hours),
                "h",
                b.crashed_runs_unpriced > 0 ? ` · ${b.crashed_runs_unpriced} not costed` : '')),
        (0, jsx_runtime_1.h)("div", { className: "burn-tile" },
            (0, jsx_runtime_1.h)("span", { className: "burn-label" }, "Top namespace by crash cost"),
            (0, jsx_runtime_1.h)("strong", { className: "burn-value burn-value-sm" }, b.top_wasting_namespace || '—'),
            (0, jsx_runtime_1.h)("span", { className: "burn-sub" }, b.top_wasting_namespace ? money(b.top_wasting_namespace_usd, cur) : 'no costed crashes in this window')),
        (0, jsx_runtime_1.h)("div", { className: "burn-tile burn-tile-note" },
            (0, jsx_runtime_1.h)("button", { className: "btn btn-quiet", onClick: () => setOpenCard(!openCard), "aria-expanded": openCard ? 'true' : 'false' }, openCard ? 'Hide rate card' : 'Rate card'),
            b.unpriced_gpus > 0 ? ((0, jsx_runtime_1.h)("span", { className: "burn-warn", title: (b.unpriced_models || []).join(', ') },
                b.unpriced_gpus,
                " GPU(s) have no rate and are excluded")) : null),
        openCard ? ((0, jsx_runtime_1.h)("div", { className: "burn-card" },
            (0, jsx_runtime_1.h)("table", { className: "tl-detail-table" },
                (0, jsx_runtime_1.h)("tbody", null, models.map((m) => ((0, jsx_runtime_1.h)("tr", { key: m },
                    (0, jsx_runtime_1.h)("th", null, m),
                    (0, jsx_runtime_1.h)("td", null,
                        money(b.rate_card ? b.rate_card[m] : null, cur),
                        "/GPU-hr")))))),
            (0, jsx_runtime_1.h)("ul", { className: "burn-caveats" }, (b.caveats || []).map((c, i) => (0, jsx_runtime_1.h)("li", { key: 'cav' + i }, c))),
            (0, jsx_runtime_1.h)("p", { className: "muted" },
                "Change these under ",
                (0, jsx_runtime_1.h)("code", null, "pricing.gpu_hourly_rates"),
                " in the config file."))) : null));
}
/** Compact plan badge for the top bar. */
function PlanBadge(props) {
    const l = props.lic;
    const tier = l ? l.tier : 'free';
    const label = tier === 'free' ? 'Free' : tier === 'pro' ? 'Pro' : 'Enterprise';
    const warn = !!l && (l.expired || l.over_node_limit);
    return ((0, jsx_runtime_1.h)("button", { className: 'plan-badge plan-' + tier + (warn ? ' plan-warn' : ''), onClick: props.onOpen, title: l ? l.reason : 'Licence status' },
        label,
        warn ? ' !' : ''));
}
/** The licence panel: status, limits and how to apply a key. No popups, no dead buttons. */
function renderLicensePanel() {
    const l = store_1.timeline.license;
    if (!l) {
        return ((0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Licence"),
            (0, jsx_runtime_1.h)("p", { className: "muted", style: { marginTop: '8px' } }, "Licence status has not been read yet."),
            (0, jsx_runtime_1.h)("button", { className: "btn", style: { marginTop: '12px' }, onClick: () => store.refreshTimelines(true) }, "Check now")));
    }
    const features = Object.keys(l.features || {}).sort();
    return ((0, jsx_runtime_1.h)("div", { className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-title" },
            "Licence \u2014 ",
            l.tier === 'free' ? 'Free' : l.tier === 'pro' ? 'Pro' : 'Enterprise'),
        (0, jsx_runtime_1.h)("p", { style: { marginTop: '8px' } }, l.reason),
        l.expired ? ((0, jsx_runtime_1.h)("div", { className: "banner banner-warn", style: { marginTop: '10px' } }, "This licence has expired. Collection, all six rules, the live console and the 24-hour crash timeline are unaffected \u2014 only the licensed features are switched off.")) : null,
        l.over_node_limit ? ((0, jsx_runtime_1.h)("div", { className: "banner banner-warn", style: { marginTop: '10px' } },
            "This instance sees ",
            l.nodes_observed,
            " GPU node(s), above the ",
            l.max_nodes,
            " this licence covers. Nothing has been switched off: GPU Lens reports the overage and leaves monitoring alone.")) : null,
        (0, jsx_runtime_1.h)("table", { className: "kv", style: { marginTop: '12px' } },
            (0, jsx_runtime_1.h)("tbody", null,
                l.org ? (0, jsx_runtime_1.h)("tr", { key: "org" },
                    (0, jsx_runtime_1.h)("th", null, "Organization"),
                    (0, jsx_runtime_1.h)("td", null, l.org)) : null,
                l.license_id ? (0, jsx_runtime_1.h)("tr", { key: "id" },
                    (0, jsx_runtime_1.h)("th", null, "Licence id"),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("code", null, l.license_id))) : null,
                (0, jsx_runtime_1.h)("tr", { key: "src" },
                    (0, jsx_runtime_1.h)("th", null, "Key source"),
                    (0, jsx_runtime_1.h)("td", null, l.source === 'none' ? 'none set' : l.source)),
                l.expires_at ? ((0, jsx_runtime_1.h)("tr", { key: "exp" },
                    (0, jsx_runtime_1.h)("th", null, "Expires"),
                    (0, jsx_runtime_1.h)("td", null,
                        new Date(l.expires_at).toISOString().slice(0, 10),
                        l.days_remaining !== null && l.days_remaining !== undefined && !l.expired ? ` (${l.days_remaining} day(s) left)` : ''))) : null,
                (0, jsx_runtime_1.h)("tr", { key: "nodes" },
                    (0, jsx_runtime_1.h)("th", null, "GPU nodes"),
                    (0, jsx_runtime_1.h)("td", null,
                        l.nodes_observed,
                        " observed",
                        l.max_nodes > 0 ? ` · ${l.max_nodes} licensed` : '')),
                (0, jsx_runtime_1.h)("tr", { key: "clusters" },
                    (0, jsx_runtime_1.h)("th", null, "Clusters"),
                    (0, jsx_runtime_1.h)("td", null, l.max_clusters)),
                (0, jsx_runtime_1.h)("tr", { key: "ret" },
                    (0, jsx_runtime_1.h)("th", null, "Timeline retention"),
                    (0, jsx_runtime_1.h)("td", null,
                        l.retention_days,
                        " day(s)")))),
        (0, jsx_runtime_1.h)("h4", { style: { marginTop: '16px' } }, "Features"),
        (0, jsx_runtime_1.h)("ul", { className: "feature-list" }, features.map((f) => ((0, jsx_runtime_1.h)("li", { key: f, className: l.features[f] ? 'feat-on' : 'feat-off' },
            (0, jsx_runtime_1.h)("span", { className: "feat-mark" }, l.features[f] ? '✓' : '–'),
            (l.feature_labels && l.feature_labels[f]) || f)))),
        l.upgrade_hint ? ((0, jsx_runtime_1.h)("div", { className: "license-hint" },
            (0, jsx_runtime_1.h)("h4", null, "Applying a key"),
            (0, jsx_runtime_1.h)("p", null, l.upgrade_hint),
            (0, jsx_runtime_1.h)("pre", { className: "code-block" }, 'GPULENS_LICENSE_KEY=gpulens-… ./gpulens\n\n# or, from a Kubernetes Secret:\n./gpulens -license-key-file /etc/gpulens/license.key'),
            (0, jsx_runtime_1.h)("p", { className: "muted" }, "Verification is an offline Ed25519 signature check. GPU Lens never contacts a licence server, and a bad key never stops the console: the instance runs Free and says why."))) : null));
}

  };
  __modules["live/LiveConsole"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LiveConsole = LiveConsole;
// "Go Live" console. The simulated demo (App.tsx) draws the same shell (shell.tsx); nothing here changes its data.
const jsx_runtime_1 = require("../jsx-runtime");
const store = require("./store");
const store_1 = require("./store");
const App_1 = require("../App");
const ui_1 = require("./ui");
const views_a_1 = require("./views_a");
const views_b_1 = require("./views_b");
const views_c_1 = require("./views_c");
const TimelineView_1 = require("./TimelineView");
const finops_1 = require("./finops");
const shell_1 = require("../shell");
const theme_1 = require("../theme");
// Every view the console can show. The sidebar groups some of them under one entry: Sources holds the source
// status, the checks, host vitals and connections; Rules & thresholds holds both. Old ?live_tab= links keep working.
const VIEWS = ['command', 'timelines', 'fleet', 'preflight', 'gpus', 'incidents', 'capacity', 'workloads', 'sources', 'host', 'connections', 'thresholds', 'activity', 'rules', 'license'];
const SOURCES_VIEWS = [
    ['sources', 'Status'],
    ['preflight', 'Checks'],
    ['host', 'Host vitals'],
    ['connections', 'Connections'],
];
const RULES_VIEWS = [
    ['thresholds', 'Thresholds'],
    ['rules', 'Rules'],
];
function initialTab() {
    try {
        const t = new URLSearchParams(window.location.search).get('live_tab') || '';
        return VIEWS.indexOf(t) >= 0 ? t : 'command';
    }
    catch {
        return 'command';
    }
}
function LiveConsole(props) {
    const [tab, setTabRaw] = (0, jsx_runtime_1.useState)(initialTab());
    const [gpuFilters, setGpuFilters] = (0, jsx_runtime_1.useState)({ q: '', node: 'all', sort: 'index', status: 'all' });
    const [openGpu, setOpenGpu] = (0, jsx_runtime_1.useState)('');
    const [sev, setSev] = (0, jsx_runtime_1.useState)('all');
    const [cat, setCat] = (0, jsx_runtime_1.useState)('all');
    const [query, setQuery] = (0, jsx_runtime_1.useState)('');
    const [selected, setSelected] = (0, jsx_runtime_1.useState)(null);
    const [incView, setIncView] = (0, jsx_runtime_1.useState)('queue');
    const [conn, setConn] = (0, jsx_runtime_1.useState)(null);
    const [thDraft, setThDraft] = (0, jsx_runtime_1.useState)({});
    const [actFilter, setActFilter] = (0, jsx_runtime_1.useState)('all');
    function setTab(t) {
        setTabRaw(t);
        try {
            const u = new URL(window.location.href);
            u.searchParams.set('live_tab', t);
            window.history.replaceState(null, '', u.toString());
        }
        catch {
            /* non-critical */
        }
    }
    (0, jsx_runtime_1.useEffect)(() => {
        store.enter();
        return () => store.leave();
    }, []);
    // The crash feed is fetched separately from the 2-second state poll: it changes rarely and the state
    // payload is already large. Same pattern the Fleet tab uses.
    store.timeline.focus = tab === 'timelines';
    (0, jsx_runtime_1.useEffect)(() => {
        void store.refreshTimelines(tab === 'timelines' || tab === 'license');
    }, [tab]);
    (0, jsx_runtime_1.useEffect)(() => {
        const id = window.setInterval(() => void store.refreshTimelines(false), 10000);
        return () => window.clearInterval(id);
    }, []);
    const s = store_1.live.state;
    store_1.live.fleetFocus = tab === 'fleet';
    // Seed the connection form once the first state arrives (and again whenever the server config changes underneath us).
    const cfgKey = s ? JSON.stringify(s.config) : '';
    (0, jsx_runtime_1.useEffect)(() => {
        if (s)
            setConn((0, views_b_1.draftFromConfig)(s.config));
    }, [cfgKey]);
    if (!s) {
        return ((0, jsx_runtime_1.h)("div", { className: "boot" },
            (0, jsx_runtime_1.h)("div", { className: "card empty-card" },
                (0, jsx_runtime_1.h)(shell_1.BrandMark, null),
                (0, jsx_runtime_1.h)("h1", { className: "card-title" }, store_1.live.error ? 'Cannot reach the GPU Lens backend' : 'Going live…'),
                (0, jsx_runtime_1.h)("p", { className: "muted" }, store_1.live.error || 'Starting collection and checking every telemetry source (host, NVIDIA driver, DCGM, Prometheus, Kubernetes).'),
                (0, jsx_runtime_1.h)("div", { className: "row-gap" },
                    (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => store.refresh() }, "Retry"),
                    (0, jsx_runtime_1.h)("button", { className: "btn", onClick: props.onExit }, "Open demo scenarios")))));
    }
    if (!s.status.supported) {
        return ((0, jsx_runtime_1.h)("div", { className: "boot" },
            (0, jsx_runtime_1.h)("div", { className: "card empty-card" },
                (0, jsx_runtime_1.h)(shell_1.BrandMark, null),
                (0, jsx_runtime_1.h)("h1", { className: "card-title" }, "Go Live is switched off"),
                (0, jsx_runtime_1.h)("p", { className: "muted" }, s.status.unsupported_reason || 'The live console is disabled in this build.'),
                (0, jsx_runtime_1.h)("div", { className: "row-gap" },
                    (0, jsx_runtime_1.h)("button", { className: "btn", onClick: props.onExit }, "Open demo scenarios")))));
    }
    const ov = s.overview;
    const canOperate = s.status.can_operate !== false;
    const fleetOn = !!(store_1.live.fleet && store_1.live.fleet.enabled);
    const hasWorkloads = (s.pods && s.pods.length > 0) || (store.timeline.list ? store.timeline.list.total > 0 : false);
    // A standalone GPU host (README path C/D) has no pods, so a crash feed can never populate there. Promoting an
    // always-empty Crashes entry would be worse than not showing it (see the nav below).
    const incidents = (ov && ov.active_incidents) || [];
    const running = s.status.state === 'running';
    const stale = running && store_1.live.lastFetchAt > 0 && Date.now() - store_1.live.lastFetchAt > Math.max(8000, s.status.interval_seconds * 4000);
    const filteredIncidents = incidents.filter((inc) => {
        if (sev !== 'all' && inc.severity !== sev)
            return false;
        if (cat !== 'all' && inc.category !== cat)
            return false;
        if (query.trim()) {
            const q = query.toLowerCase();
            const hay = `${inc.title} ${inc.summary} ${inc.rule_id} ${(inc.affected_resources || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q))
                return false;
        }
        return true;
    });
    const openIncident = (inc) => {
        setSelected(inc);
        setIncView('detail');
        setTab('incidents');
    };
    const selectedNow = selected ? incidents.find((i) => i.fingerprint === selected.fingerprint) || selected : incidents[0] || null;
    async function saveConn() {
        if (!conn || !s)
            return;
        const patch = (0, views_b_1.buildConfigPatch)(conn, s.config);
        if (await store.saveConfig(patch))
            setConn(null);
    }
    async function applyThresholds() {
        const o = {};
        for (const k of Object.keys(thDraft)) {
            const v = thDraft[k];
            if (v !== '' && !Number.isNaN(Number(v)) && Number(v) !== s.thresholds[k])
                o[k] = Number(v);
        }
        if (Object.keys(o).length && (await store.saveThresholds(o, false)))
            setThDraft({});
    }
    async function resetThresholds() {
        if (await store.saveThresholds(null, true))
            setThDraft({});
    }
    const pf = s.preflight;
    const counts = (ov && ov.active_incident_counts) || { critical: 0, warning: 0, inconclusive: 0 };
    const connected = s.sources.filter((x) => x.state === 'connected' || x.state === 'degraded').length;
    const enabled = s.sources.filter((x) => x.enabled).length;
    const crashTotal = store.timeline.list ? store.timeline.list.total : 0;
    const noGpuYet = s.gpus.length === 0 && s.status.tick > 0;
    const cluster = (ov && ov.cluster_name) || s.status.hostname;
    const nav = [
        {
            label: 'Monitor',
            items: [
                { key: 'command', label: 'Overview' },
                ...(hasWorkloads || tab === 'timelines'
                    ? [{ key: 'timelines', label: 'Crashes', count: crashTotal || null, tone: (crashTotal > 0 ? 'critical' : '') }]
                    : []),
                { key: 'incidents', label: 'Incidents', count: incidents.length || null, tone: (counts.critical ? 'critical' : counts.warning ? 'warning' : '') },
                { key: 'gpus', label: 'GPUs', count: s.gpus.length || null },
                ...(fleetOn || tab === 'fleet' ? [{ key: 'fleet', label: 'Fleet', count: store_1.live.fleet ? store_1.live.fleet.totals.members : null }] : []),
            ],
        },
        {
            label: 'Plan',
            items: [
                { key: 'capacity', label: 'Capacity' },
                { key: 'workloads', label: 'Workloads', count: s.pods && s.pods.length ? s.pods.length : null },
            ],
        },
        {
            label: 'Setup',
            items: [
                { key: 'sources', label: 'Sources', count: `${connected} of ${enabled}`, tone: (connected < enabled ? 'warning' : ''), also: SOURCES_VIEWS.map((x) => x[0]) },
                { key: 'thresholds', label: 'Rules & thresholds', also: RULES_VIEWS.map((x) => x[0]) },
                { key: 'activity', label: 'Activity log' },
                { key: 'license', label: 'Licence' },
            ],
        },
    ];
    let title = '';
    let sub = null;
    let body = null;
    switch (tab) {
        case 'command':
            title = 'Overview';
            sub = `${cluster} · ${s.gpus.length} GPU${s.gpus.length === 1 ? '' : 's'} · read-only`;
            body = ((0, jsx_runtime_1.h)("div", { className: "stack" },
                crashTotal > 0 ? ((0, jsx_runtime_1.h)("div", { className: "attention" },
                    (0, jsx_runtime_1.h)("p", null,
                        (0, jsx_runtime_1.h)("strong", null,
                            crashTotal,
                            " GPU workload",
                            crashTotal === 1 ? '' : 's',
                            " crashed in the last ",
                            store.timeline.filters.windowHours >= 48 ? `${Math.round(store.timeline.filters.windowHours / 24)} days` : `${store.timeline.filters.windowHours} hours`,
                            "."),
                        ' ',
                        "Each one has its GPU, container and Kubernetes events lined up on one timeline."),
                    (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: () => setTab('timelines') }, "Review crashes"))) : null,
                !noGpuYet ? ((0, jsx_runtime_1.h)("div", { className: `health-banner ${(0, views_a_1.verdictClass)(pf.verdict)}` },
                    (0, jsx_runtime_1.h)("div", null,
                        (0, jsx_runtime_1.h)("div", { className: "health-line" },
                            (0, jsx_runtime_1.h)("span", { className: `badge ${(0, views_a_1.verdictClass)(pf.verdict)}` }, pf.verdict),
                            (0, jsx_runtime_1.h)("strong", null, pf.verdict_text)),
                        ov && s.gpus.length > 0 ? (0, jsx_runtime_1.h)("div", { className: "lv-note" }, ov.fleet_health_headline) : null))) : null,
                (0, views_a_1.renderCommandCenter)(store_1.live, s, setTab, props.onExit),
                !noGpuYet ? (0, jsx_runtime_1.h)(finops_1.BurnStrip, { burn: store.timeline.burn }) : null));
            break;
        case 'timelines':
            title = 'Crashes';
            sub = 'GPU workloads that exited, with their GPU, container and Kubernetes events on one timeline';
            body = (0, TimelineView_1.renderTimelines)({ onOpenSimulation: props.onExit });
            break;
        case 'license':
            title = 'Licence';
            body = (0, finops_1.renderLicensePanel)();
            break;
        case 'fleet':
            title = 'Fleet';
            sub = 'Every GPU Lens instance this one can see';
            body = (0, views_c_1.renderFleet)(store_1.live);
            break;
        case 'gpus':
            title = 'GPUs';
            body = (0, views_a_1.renderGPUs)(store_1.live, s, gpuFilters, setGpuFilters, openGpu, setOpenGpu);
            break;
        case 'incidents':
            title = 'Incidents';
            sub = 'What the six deterministic rules found this cycle';
            body = ((0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)(shell_1.SubNav, { items: [['queue', `Queue (${incidents.length})`], ['detail', 'Detail']], active: incView, onChange: setIncView }),
                incView === 'queue'
                    ? (0, App_1.renderIncidentsTab)(filteredIncidents, sev, setSev, cat, setCat, query, setQuery, openIncident)
                    : (0, App_1.renderIncidentDetailTab)(selectedNow, incidents, setSelected),
                incidents.length === 0 && s.gpus.length === 0 && ((0, jsx_runtime_1.h)("div", { className: "blindspot-box" },
                    (0, jsx_runtime_1.h)("strong", null, "No telemetry, no verdict."),
                    " The incident list is empty because no GPU is reporting \u2014 not because the fleet is healthy."))));
            break;
        case 'capacity':
            title = 'Capacity';
            body = ov && ov.capacity_summary && s.gpus.length ? ((0, jsx_runtime_1.h)("div", { className: "stack" },
                (0, jsx_runtime_1.h)(finops_1.BurnStrip, { burn: store.timeline.burn }),
                (0, App_1.renderCapacityTab)(ov.capacity_summary))) : ((0, jsx_runtime_1.h)("div", { className: "card empty-card" },
                (0, jsx_runtime_1.h)("h2", { className: "card-title" }, "Capacity needs GPU telemetry"),
                (0, jsx_runtime_1.h)("p", { className: "muted" }, "Capacity math runs as soon as a source reports GPUs.")));
            break;
        case 'workloads':
            title = 'Workloads';
            body = (0, views_b_1.renderWorkloads)(s);
            break;
        case 'sources':
        case 'preflight':
        case 'host':
        case 'connections': {
            title = 'Sources';
            sub = 'Where GPU Lens reads telemetry from. Every request it makes is read-only.';
            let inner = null;
            if (tab === 'sources')
                inner = (0, views_b_1.renderSources)(s, () => store.recheck(), store_1.live.busy);
            else if (tab === 'preflight')
                inner = (0, views_a_1.renderPreflight)(store_1.live, s, () => store.recheck());
            else if (tab === 'host')
                inner = (0, views_a_1.renderHost)(store_1.live, s);
            else
                inner = conn
                    ? ((0, jsx_runtime_1.h)("div", null,
                        (0, views_b_1.renderConnections)(s, conn, setConn, saveConn, () => setConn((0, views_b_1.draftFromConfig)(s.config)), store_1.live.busy),
                        (0, views_c_1.renderAlerting)(s, canOperate, store_1.live.busy, () => store.testAlerts()),
                        (0, views_c_1.renderPersistence)(s)))
                    : (0, jsx_runtime_1.h)("div", { className: "card card-pad" },
                        (0, jsx_runtime_1.h)("p", { className: "muted" }, "Loading\u2026"));
            body = ((0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)(shell_1.SubNav, { items: SOURCES_VIEWS, active: tab, onChange: setTab }),
                inner));
            break;
        }
        case 'thresholds':
        case 'rules':
            title = 'Rules & thresholds';
            sub = 'Six deterministic rules. Change a threshold here; the rules themselves are fixed.';
            body = ((0, jsx_runtime_1.h)("div", null,
                (0, jsx_runtime_1.h)(shell_1.SubNav, { items: RULES_VIEWS, active: tab, onChange: setTab }),
                tab === 'thresholds'
                    ? (0, views_b_1.renderThresholds)(s, thDraft, setThDraft, applyThresholds, resetThresholds, store_1.live.busy, canOperate)
                    : (0, App_1.renderRulesTab)(s.rules || [])));
            break;
        case 'activity':
            title = 'Activity log';
            body = (0, views_b_1.renderActivity)(store_1.live, s, actFilter, setActFilter);
            break;
        default:
            body = null;
    }
    const runtimeLine = `${s.status.runtime} v${s.status.version} · ${s.status.hostname} · cycle ${s.status.tick} · every ${s.status.interval_seconds}s` +
        (s.status.last_tick_duration_ms ? ` · last cycle ${(0, ui_1.num)(s.status.last_tick_duration_ms, 0)} ms` : '');
    const statusKind = !running ? 'is-paused' : stale ? 'is-stalled' : noGpuYet ? 'is-nodata' : 'is-live';
    const statusText = !running ? 'Paused' : stale ? 'Stalled' : noGpuYet ? 'Live · no GPU data' : `Live · every ${s.status.interval_seconds}s`;
    const menu = [
        running
            ? { label: 'Pause collection', onClick: () => store.stop(), disabled: store_1.live.busy !== '' || !canOperate, title: canOperate ? '' : 'Viewer role: read-only' }
            : { label: 'Resume collection', onClick: () => store.start(), disabled: store_1.live.busy !== '' },
        { label: 'Export snapshot (JSON)', onClick: () => (0, ui_1.download)(`gpu-lens-live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, store.exportSnapshot()) },
        (0, theme_1.themeMenuItem)(),
        { label: 'Open demo scenarios', onClick: props.onExit },
    ];
    return ((0, jsx_runtime_1.h)(shell_1.Shell, { context: fleetOn && store_1.live.fleet && store_1.live.fleet.members.length > 1 ? ((0, jsx_runtime_1.h)("select", { className: "input app-select", "aria-label": "GPU Lens instance", title: "Jump to another GPU Lens instance in this fleet", onChange: (e) => {
                const m = (store_1.live.fleet ? store_1.live.fleet.members : []).find((x) => x.name === e.target.value);
                if (m && m.kind === 'peer' && m.url && m.url.indexOf('http') === 0)
                    window.open(m.url, '_blank', 'noopener');
            } }, (store_1.live.fleet ? store_1.live.fleet.members : []).map((m) => ((0, jsx_runtime_1.h)("option", { key: m.name, value: m.name, selected: m.kind === 'local' },
            m.name,
            m.kind === 'local' ? ' (this instance)' : '',
            m.license_limited ? ' · Pro' : ''))))) : ((0, jsx_runtime_1.h)("span", { className: "app-cluster", title: "Cluster or host this console reads from" }, cluster)), status: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            (0, jsx_runtime_1.h)("span", { className: 'status-pill ' + statusKind, title: runtimeLine },
                (0, jsx_runtime_1.h)("span", { className: "status-dot" }),
                statusText),
            s.status.emulated ? (0, jsx_runtime_1.h)("span", { className: "tag tag-lab", title: "The connected endpoints are the GPU Lens Live Lab emulator, not real hardware" }, "Synthetic test lab") : null), actions: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            (0, jsx_runtime_1.h)(shell_1.SeverityChip, { critical: counts.critical, warning: counts.warning, inconclusive: counts.inconclusive, onClick: () => setTab('incidents') }),
            (0, jsx_runtime_1.h)(finops_1.PlanBadge, { lic: store.timeline.license, onOpen: () => setTab('license') }),
            s.status.auth_enabled ? ((0, jsx_runtime_1.h)("span", { className: "app-user", title: "Signed in with HTTP basic authentication" },
                s.status.user,
                " (",
                s.status.role,
                ")")) : null,
            (0, jsx_runtime_1.h)("button", { className: "btn", disabled: store_1.live.busy !== '' || !canOperate, title: canOperate ? 'Check every source again now' : 'Viewer role: read-only', onClick: () => store.recheck() }, store_1.live.busy === 'recheck' ? 'Checking…' : 'Re-check')), menu: menu, nav: nav, active: tab, onNav: setTab, navFooter: (0, jsx_runtime_1.h)("button", { className: "nav-demo", onClick: props.onExit }, "Try a demo scenario \u2192"), notices: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            (0, views_c_1.viewerBanner)(s),
            s.status.emulated && ((0, jsx_runtime_1.h)("div", { className: "lv-emulated" },
                (0, jsx_runtime_1.h)("b", null, "Synthetic data."),
                " The connected DCGM and Kubernetes endpoints are the GPU Lens ",
                (0, jsx_runtime_1.h)("span", { className: "mono" }, "Live Lab"),
                " emulator, not real hardware. Everything is computed live, but these GPUs do not exist.")),
            store_1.live.error && ((0, jsx_runtime_1.h)("div", { className: "lv-alert error" },
                (0, jsx_runtime_1.h)("span", null,
                    (0, jsx_runtime_1.h)("b", null, "Connection problem:"),
                    " ",
                    store_1.live.error),
                (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => store.clearMessages() }, "Dismiss"))),
            store_1.live.notice && ((0, jsx_runtime_1.h)("div", { className: "lv-alert ok" },
                (0, jsx_runtime_1.h)("span", null, store_1.live.notice),
                (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => store.clearMessages() }, "Dismiss"))),
            !running && ((0, jsx_runtime_1.h)("div", { className: "lv-alert warn" },
                (0, jsx_runtime_1.h)("span", null,
                    (0, jsx_runtime_1.h)("b", null, "Collection is not running."),
                    " ",
                    s.status.state_reason || 'Press Resume to start collecting again.'),
                (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: () => store.start() }, "Resume")))), footer: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
            "Read-only by construction: every request GPU Lens makes to your infrastructure is a GET/HEAD or an allow-listed nvidia-smi / amd-smi query.",
            s.alerts && s.alerts.enabled ? ' Alerts are POSTed only to the destinations configured at startup.' : '',
            (0, jsx_runtime_1.h)("span", { className: "app-footer-meta" },
                runtimeLine,
                ov ? ` · ${ov.data_mode}` : '')) },
        (0, jsx_runtime_1.h)(shell_1.PageHead, { title: title, sub: sub }),
        body));
}

  };
  __modules["live/SimTimelineView"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimTimelines = SimTimelines;
// Crash Timeline in the offline simulation.
//
// Same correlator, same renderer (crashview.tsx), same honest-precision rules as the live view — only the
// endpoint differs. If a fixture scenario carries no crash-timeline events, the view says so instead of
// pretending the cluster was clean.
const jsx_runtime_1 = require("../jsx-runtime");
const crashview_1 = require("./crashview");
async function getJSON(path) {
    const resp = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!resp.ok)
        throw new Error(`HTTP ${resp.status}`);
    return (await resp.json());
}
/** A component (not a render function) so its hooks belong to it, not to whichever view draws it. */
function SimTimelines(props) {
    const [list, setList] = (0, jsx_runtime_1.useState)(null);
    const [detail, setDetail] = (0, jsx_runtime_1.useState)(null);
    const [selected, setSelected] = (0, jsx_runtime_1.useState)('');
    const [err, setErr] = (0, jsx_runtime_1.useState)('');
    (0, jsx_runtime_1.useEffect)(() => {
        let cancelled = false;
        setList(null);
        setDetail(null);
        setSelected('');
        setErr('');
        getJSON('/api/v1/timelines')
            .then((l) => {
            if (cancelled)
                return;
            setList(l);
            const rows = l.timelines || [];
            if (rows.length > 0) {
                setSelected(rows[0].id);
                getJSON('/api/v1/timelines/' + encodeURIComponent(rows[0].id))
                    .then((d) => { if (!cancelled)
                    setDetail(d); })
                    .catch(() => undefined);
            }
        })
            .catch((e) => { if (!cancelled)
            setErr(e?.message || 'Could not load crash timelines.'); });
        return () => { cancelled = true; };
    }, [props.scenarioID]);
    function open(id) {
        setSelected(id);
        setDetail(null);
        getJSON('/api/v1/timelines/' + encodeURIComponent(id))
            .then(setDetail)
            .catch(() => setErr('Could not load that crash timeline.'));
    }
    if (err)
        return (0, jsx_runtime_1.h)("div", { className: "card card-pad" },
            (0, jsx_runtime_1.h)("h2", { className: "card-title" }, "Crash timelines"),
            (0, jsx_runtime_1.h)("p", { className: "muted" }, err));
    if (!list)
        return (0, jsx_runtime_1.h)("div", { className: "card card-pad" },
            (0, jsx_runtime_1.h)("p", { className: "muted" }, "Loading crash timelines\u2026"));
    const rows = list.timelines || [];
    if (rows.length === 0) {
        return ((0, jsx_runtime_1.h)("div", { className: "card empty-card" },
            (0, jsx_runtime_1.h)("h2", { className: "card-title" }, "No GPU crashes in this scenario"),
            (0, jsx_runtime_1.h)("p", { className: "muted" },
                "This scenario has no crash-timeline events. Pick ",
                (0, jsx_runtime_1.h)("strong", null, "GPU Crash Timeline"),
                " or ",
                (0, jsx_runtime_1.h)("strong", null, "Workload failure correlation"),
                " in the scenario menu at the top to see a full correlated crash.")));
    }
    return ((0, jsx_runtime_1.h)("div", { className: "crash-split" },
        (0, jsx_runtime_1.h)("div", { className: "crash-list", "aria-label": "Crashes" },
            (0, jsx_runtime_1.h)("div", { className: "crash-list-head" },
                rows.length,
                " crash",
                rows.length === 1 ? '' : 'es',
                " in this scenario"),
            rows.map((t) => ((0, jsx_runtime_1.h)(crashview_1.CrashCard, { key: t.id, row: t, selected: t.id === selected, currency: "USD", onSelect: () => open(t.id) })))),
        detail ? ((0, jsx_runtime_1.h)(crashview_1.CrashDetail, { t: detail, currency: "USD", actions: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
                (0, jsx_runtime_1.h)("a", { className: "btn btn-primary", href: `/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=markdown`, target: "_blank", rel: "noopener" }, "Export postmortem"),
                (0, jsx_runtime_1.h)("a", { className: "btn", href: `/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=json`, target: "_blank", rel: "noopener" }, "JSON")) })) : ((0, jsx_runtime_1.h)("div", { className: "card card-pad" },
            (0, jsx_runtime_1.h)("p", { className: "muted" }, "Loading\u2026")))));
}

  };
  __modules["live/store"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.timeline = exports.live = void 0;
exports.refresh = refresh;
exports.enter = enter;
exports.leave = leave;
exports.start = start;
exports.stop = stop;
exports.recheck = recheck;
exports.saveConfig = saveConfig;
exports.saveThresholds = saveThresholds;
exports.setInterval_ = setInterval_;
exports.clearMessages = clearMessages;
exports.exportSnapshot = exportSnapshot;
exports.testAlerts = testAlerts;
exports.refreshTimelines = refreshTimelines;
exports.selectTimeline = selectTimeline;
exports.setTimelineFilter = setTimelineFilter;
exports.exportPostmortem = exportPostmortem;
exports.licensed = licensed;
// Polling store for the live console. Lives outside the component tree so that polling survives re-renders;
// components read `live` and call `requestRender` through the helpers below.
const jsx_runtime_1 = require("../jsx-runtime");
const api = require("./api");
exports.live = {
    active: false,
    state: null,
    history: [],
    historyEpoch: -1,
    activity: [],
    error: '',
    notice: '',
    busy: '',
    lastFetchAt: 0,
    fetchCount: 0,
    paused: false,
    fleet: null,
    fleetAt: 0,
    fleetFocus: false,
};
const MAX_ACTIVITY = 500;
let timer;
let inFlight = false;
let consecutiveErrors = 0;
function absorb(next, replace) {
    const h = next.history;
    if (replace || h.epoch !== exports.live.historyEpoch) {
        exports.live.history = h.points.slice();
        exports.live.historyEpoch = h.epoch;
    }
    else if (h.points.length) {
        const lastKnown = exports.live.history.length ? exports.live.history[exports.live.history.length - 1].seq : 0;
        for (const p of h.points)
            if (p.seq > lastKnown)
                exports.live.history.push(p);
    }
    const cap = Math.max(60, h.capacity || 900);
    if (exports.live.history.length > cap)
        exports.live.history.splice(0, exports.live.history.length - cap);
    if (replace)
        exports.live.activity = next.activity.slice();
    else {
        const lastKnown = exports.live.activity.length ? exports.live.activity[exports.live.activity.length - 1].seq : 0;
        for (const a of next.activity)
            if (a.seq > lastKnown)
                exports.live.activity.push(a);
    }
    if (exports.live.activity.length > MAX_ACTIVITY)
        exports.live.activity.splice(0, exports.live.activity.length - MAX_ACTIVITY);
    exports.live.state = next;
}
function lastSeq() {
    return exports.live.history.length ? exports.live.history[exports.live.history.length - 1].seq : 0;
}
function lastActivitySeq() {
    return exports.live.activity.length ? exports.live.activity[exports.live.activity.length - 1].seq : 0;
}
async function refresh() {
    if (inFlight)
        return;
    inFlight = true;
    try {
        let next = await api.fetchLiveState(lastSeq(), lastActivitySeq());
        if (next.history.epoch !== exports.live.historyEpoch && exports.live.historyEpoch !== -1) {
            // The server rebuilt the series (new session or config change): reload everything from the start.
            next = await api.fetchLiveState(0, 0);
            absorb(next, true);
        }
        else {
            absorb(next, exports.live.historyEpoch === -1);
        }
        exports.live.error = '';
        exports.live.lastFetchAt = Date.now();
        exports.live.fetchCount++;
        consecutiveErrors = 0;
        if (Date.now() - exports.live.fleetAt > (exports.live.fleetFocus ? 3000 : 15000)) {
            exports.live.fleetAt = Date.now();
            try {
                exports.live.fleet = await api.fetchFleet();
            }
            catch {
                /* the fleet view is optional */
            }
        }
    }
    catch (err) {
        consecutiveErrors++;
        exports.live.error = err?.message || 'Could not reach the GPU Lens backend.';
    }
    finally {
        inFlight = false;
        (0, jsx_runtime_1.requestRender)();
    }
}
function nextDelayMs() {
    const s = exports.live.state?.status.interval_seconds || 2;
    let ms = Math.min(10, Math.max(1, s)) * 1000;
    if (typeof document !== 'undefined' && document.hidden)
        ms = Math.max(ms, 5000);
    if (consecutiveErrors > 0)
        ms = Math.min(15000, ms * (1 + consecutiveErrors));
    return ms;
}
function loop() {
    if (!exports.live.active)
        return;
    timer = window.setTimeout(async () => {
        await refresh();
        loop();
    }, nextDelayMs());
}
async function act(name, fn, reset = false) {
    exports.live.busy = name;
    exports.live.notice = '';
    (0, jsx_runtime_1.requestRender)();
    try {
        const next = await fn();
        absorb(next, reset || next.history.epoch !== exports.live.historyEpoch);
        exports.live.error = '';
        return true;
    }
    catch (err) {
        exports.live.notice = '';
        exports.live.error = err?.message || 'Request failed.';
        return false;
    }
    finally {
        exports.live.busy = '';
        (0, jsx_runtime_1.requestRender)();
    }
}
/** Enter the console: start collection on the server (unless the user paused it) and begin polling. */
async function enter() {
    if (exports.live.active)
        return;
    exports.live.active = true;
    exports.live.paused = false;
    exports.live.error = '';
    (0, jsx_runtime_1.requestRender)();
    await act('start', () => api.startLive(), true);
    loop();
}
function leave() {
    exports.live.active = false;
    if (timer !== undefined)
        window.clearTimeout(timer);
    timer = undefined;
    (0, jsx_runtime_1.requestRender)();
}
async function start() {
    exports.live.paused = false;
    await act('start', () => api.startLive());
}
async function stop() {
    exports.live.paused = true;
    await act('stop', () => api.stopLive());
}
async function recheck() {
    if (await act('recheck', () => api.recheckLive()))
        exports.live.notice = 'Re-checked every source just now.';
    (0, jsx_runtime_1.requestRender)();
}
async function saveConfig(patch) {
    const ok = await act('config', () => api.saveLiveConfig(patch), true);
    if (ok)
        exports.live.notice = 'Connection settings saved — the session restarted and every source was checked again.';
    (0, jsx_runtime_1.requestRender)();
    return ok;
}
async function saveThresholds(overrides, reset) {
    const ok = await act('thresholds', () => api.saveThresholds(overrides, reset));
    if (ok)
        exports.live.notice = reset ? 'Thresholds are back to their defaults.' : 'Thresholds updated — rules re-evaluated on the next cycle.';
    (0, jsx_runtime_1.requestRender)();
    return ok;
}
function setInterval_(seconds) {
    return saveConfig({ interval_seconds: seconds });
}
function clearMessages() {
    exports.live.error = '';
    exports.live.notice = '';
    (0, jsx_runtime_1.requestRender)();
}
// Export everything the console currently knows as one JSON document.
function exportSnapshot() {
    const s = exports.live.state;
    return JSON.stringify({
        exported_at: new Date().toISOString(),
        note: 'GPU Lens live snapshot. Read-only telemetry; secrets are never included.',
        state: s ? { ...s, history: { ...s.history, points: exports.live.history }, activity: exports.live.activity } : null,
    }, null, 2);
}
async function testAlerts() {
    exports.live.busy = 'alerts';
    exports.live.notice = '';
    (0, jsx_runtime_1.requestRender)();
    try {
        const res = await api.testAlerts();
        const ok = res.results.filter((r) => r.ok).length;
        const failed = res.results.filter((r) => !r.ok).map((r) => `${r.kind}: ${r.error}`);
        if (exports.live.state)
            exports.live.state = { ...exports.live.state, alerts: res.status };
        if (failed.length)
            exports.live.error = `Test alert: ${ok} of ${res.results.length} destination(s) accepted it. ${failed.join('; ')}`;
        else
            exports.live.notice = `Test alert delivered to ${ok} destination(s).`;
    }
    catch (err) {
        exports.live.error = err?.message || 'Test alert failed.';
    }
    finally {
        exports.live.busy = '';
        (0, jsx_runtime_1.requestRender)();
    }
}
exports.timeline = {
    list: null,
    selectedID: '',
    detail: null,
    license: null,
    burn: null,
    error: '',
    notice: '',
    loading: false,
    lastFetchAt: 0,
    focus: false,
    filters: { q: '', rootCause: 'all', namespace: 'all', node: 'all', windowHours: 24 },
};
let timelineInFlight = false;
/** Refreshes the crash feed, the licence and the burn report. */
async function refreshTimelines(force = false) {
    if (timelineInFlight)
        return;
    const age = Date.now() - exports.timeline.lastFetchAt;
    const every = exports.timeline.focus ? 10000 : 60000;
    if (!force && exports.timeline.lastFetchAt > 0 && age < every)
        return;
    timelineInFlight = true;
    exports.timeline.loading = exports.timeline.list === null;
    try {
        const f = exports.timeline.filters;
        const [list, lic, burn] = await Promise.all([
            api.fetchTimelines({
                namespace: f.namespace === 'all' ? '' : f.namespace,
                node: f.node === 'all' ? '' : f.node,
                root_cause: f.rootCause === 'all' ? '' : f.rootCause,
                since: `${Math.max(1, Math.round(f.windowHours))}h`,
                limit: 300,
            }),
            api.fetchLicense().catch(() => exports.timeline.license),
            api.fetchBurn().catch(() => exports.timeline.burn),
        ]);
        exports.timeline.list = list;
        if (lic)
            exports.timeline.license = lic;
        if (burn)
            exports.timeline.burn = burn;
        exports.timeline.error = '';
        exports.timeline.lastFetchAt = Date.now();
        // Keep the selection valid: if the selected crash aged out of the window, fall back to the newest.
        const rows = list.timelines || [];
        if (exports.timeline.selectedID && !rows.some((r) => r.id === exports.timeline.selectedID)) {
            exports.timeline.selectedID = '';
            exports.timeline.detail = null;
        }
        if (!exports.timeline.selectedID && rows.length > 0) {
            await selectTimeline(rows[0].id);
        }
        else if (exports.timeline.selectedID) {
            // Refresh the open detail so its event list keeps up with collection.
            await loadDetail(exports.timeline.selectedID);
        }
    }
    catch (err) {
        exports.timeline.error = err?.message || 'Could not load crash timelines.';
    }
    finally {
        exports.timeline.loading = false;
        timelineInFlight = false;
        (0, jsx_runtime_1.requestRender)();
    }
}
async function loadDetail(id) {
    try {
        exports.timeline.detail = await api.fetchTimeline(id);
    }
    catch (err) {
        // A timeline that aged out between the list and the detail call is not an error worth shouting about.
        if (err?.status !== 404)
            exports.timeline.error = err?.message || 'Could not load that crash timeline.';
        exports.timeline.detail = null;
    }
}
/** Selects a crash and loads its full timeline. */
async function selectTimeline(id) {
    exports.timeline.selectedID = id;
    exports.timeline.detail = null;
    exports.timeline.error = '';
    (0, jsx_runtime_1.requestRender)();
    await loadDetail(id);
    (0, jsx_runtime_1.requestRender)();
}
/** Applies a filter change and reloads. */
function setTimelineFilter(patch) {
    exports.timeline.filters = { ...exports.timeline.filters, ...patch };
    (0, jsx_runtime_1.requestRender)();
    void refreshTimelines(true);
}
/** Downloads a postmortem, surfacing an entitlement refusal as a readable notice. */
async function exportPostmortem(id, format) {
    exports.timeline.error = '';
    exports.timeline.notice = '';
    (0, jsx_runtime_1.requestRender)();
    const err = await api.exportPostmortem(id, format);
    if (err)
        exports.timeline.error = err;
    else
        exports.timeline.notice = `Postmortem downloaded as ${format === 'json' ? 'JSON' : 'Markdown'}.`;
    (0, jsx_runtime_1.requestRender)();
}
/** True when the licence allows a named feature. */
function licensed(feature) {
    return !!(exports.timeline.license && exports.timeline.license.features && exports.timeline.license.features[feature]);
}

  };
  __modules["live/TimelineView"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderTimelines = renderTimelines;
// Crash Timeline workspace — the hero view of the live console.
//
// Master/detail: the crash list on the left, the selected crash on the right (verdict, facts, a swimlane of
// GPU / container / Kubernetes events on one time axis, and the event table). The pieces are shared with the
// simulation in crashview.tsx, so both draw the same thing from the same rules.
const jsx_runtime_1 = require("../jsx-runtime");
const store = require("./store");
const store_1 = require("./store");
const crashview_1 = require("./crashview");
const ROOT_CAUSE_CHIPS = [
    ['all', 'All'],
    ['gpu_hardware_fault', 'GPU fault'],
    ['container_oom_killed', 'Out of memory'],
    ['kubernetes_eviction_or_node_failure', 'Evicted'],
    ['application_or_cuda_error', 'App error'],
];
const WINDOWS = [
    [24, 'Last 24 hours'],
    [24 * 7, 'Last 7 days'],
    [24 * 30, 'Last 30 days'],
    [24 * 90, 'Last 90 days'],
];
function matchesQuery(t, q) {
    if (!q.trim())
        return true;
    const hay = `${t.pod} ${t.namespace} ${t.node} ${t.root_cause_label} ${t.termination_reason || ''} ${t.exit_code ?? ''}`.toLowerCase();
    return hay.includes(q.trim().toLowerCase());
}
function windowLabel(hours) {
    return hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`;
}
function renderTimelines(props) {
    const list = store_1.timeline.list;
    const f = store_1.timeline.filters;
    const currency = (store_1.timeline.burn && store_1.timeline.burn.currency) || 'USD';
    const canExtend = store.licensed('extended_retention');
    const canExport = store.licensed('postmortem_export');
    if (!list && store_1.timeline.loading) {
        return (0, jsx_runtime_1.h)("div", { className: "card card-pad" },
            (0, jsx_runtime_1.h)("p", { className: "muted" }, "Loading crash timelines\u2026"));
    }
    if (!list) {
        return ((0, jsx_runtime_1.h)("div", { className: "card card-pad" },
            (0, jsx_runtime_1.h)("h2", { className: "card-title" }, "Crash timelines are not available"),
            (0, jsx_runtime_1.h)("p", { className: "muted" }, store_1.timeline.error || 'The crash timeline has not been collected yet.'),
            (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => store.refreshTimelines(true) }, "Retry")));
    }
    const rows = (list.timelines || []).filter((t) => matchesQuery(t, f.q));
    const namespaces = list.namespaces || [];
    const nodes = list.nodes || [];
    return ((0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
        store_1.timeline.error ? (0, jsx_runtime_1.h)("div", { className: "note note-error" }, store_1.timeline.error) : null,
        store_1.timeline.notice ? (0, jsx_runtime_1.h)("div", { className: "note note-ok" }, store_1.timeline.notice) : null,
        (0, jsx_runtime_1.h)("div", { className: "toolbar" },
            (0, jsx_runtime_1.h)("label", { className: "sr-only", for: "crash-search" }, "Search crashes"),
            (0, jsx_runtime_1.h)("input", { id: "crash-search", className: "input toolbar-search", type: "search", placeholder: "Search pod, namespace, node or exit code", value: f.q, onInput: (e) => store.setTimelineFilter({ q: e.target.value }) }),
            (0, jsx_runtime_1.h)("div", { className: "segmented", role: "group", "aria-label": "Root cause" }, ROOT_CAUSE_CHIPS.map(([key, label]) => ((0, jsx_runtime_1.h)("button", { key: key, className: 'segmented-item' + (f.rootCause === key ? ' active' : ''), "aria-pressed": f.rootCause === key ? 'true' : 'false', onClick: () => store.setTimelineFilter({ rootCause: key }) }, label)))),
            namespaces.length > 1 ? ((0, jsx_runtime_1.h)("select", { className: "input", "aria-label": "Namespace", value: f.namespace, onChange: (e) => store.setTimelineFilter({ namespace: e.target.value }) },
                (0, jsx_runtime_1.h)("option", { value: "all" }, "All namespaces"),
                namespaces.map((n) => (0, jsx_runtime_1.h)("option", { key: n, value: n, selected: f.namespace === n }, n)))) : null,
            nodes.length > 1 ? ((0, jsx_runtime_1.h)("select", { className: "input", "aria-label": "Node", value: f.node, onChange: (e) => store.setTimelineFilter({ node: e.target.value }) },
                (0, jsx_runtime_1.h)("option", { value: "all" }, "All nodes"),
                nodes.map((n) => (0, jsx_runtime_1.h)("option", { key: n, value: n, selected: f.node === n }, n)))) : null,
            (0, jsx_runtime_1.h)("select", { className: "input", "aria-label": "Time window", title: canExtend ? 'How far back to look' : 'History beyond 24 hours needs a GPU Lens Pro licence. Collection, all six rules and the live console are unaffected.', onChange: (e) => store.setTimelineFilter({ windowHours: Number(e.target.value) }) }, WINDOWS.map(([hours, label]) => {
                const locked = hours > 24 && !canExtend;
                return ((0, jsx_runtime_1.h)("option", { key: label, value: String(hours), selected: f.windowHours === hours, disabled: locked },
                    label,
                    locked ? ' (Pro)' : ''));
            }))),
        list.coverage_gaps && list.coverage_gaps.length > 0 ? ((0, jsx_runtime_1.h)("details", { className: "note note-gap" },
            (0, jsx_runtime_1.h)("summary", null,
                "Some telemetry was missing in this window (",
                list.coverage_gaps.length,
                " gap",
                list.coverage_gaps.length === 1 ? '' : 's',
                "), so a crash drawn across it may be incomplete."),
            (0, jsx_runtime_1.h)("ul", null, list.coverage_gaps.map((g, i) => (0, jsx_runtime_1.h)("li", { key: 'cg' + i }, g))))) : null,
        rows.length === 0 ? ((0, jsx_runtime_1.h)("div", { className: "card empty-card" },
            (0, jsx_runtime_1.h)("h2", { className: "card-title" },
                "No GPU workload crashed in the last ",
                windowLabel(f.windowHours)),
            (0, jsx_runtime_1.h)("p", { className: "muted" },
                "GPU Lens is holding ",
                list.stored_events,
                " timeline event",
                list.stored_events === 1 ? '' : 's',
                " and keeps ",
                Math.round(list.retention_hours),
                " hours of history.",
                (list.total || 0) > 0 && f.q ? ' Clear the search to see every crash.' : ''),
            (0, jsx_runtime_1.h)("div", { className: "option-row" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("strong", null, "See what a crash looks like"),
                    (0, jsx_runtime_1.h)("span", null, "The demo has a GPU fault (XID 79) and an out-of-memory crash side by side. No GPU needed.")),
                (0, jsx_runtime_1.h)("button", { className: "btn", onClick: props.onOpenSimulation }, "Open the demo")))) : ((0, jsx_runtime_1.h)("div", { className: "crash-split" },
            (0, jsx_runtime_1.h)("div", { className: "crash-list", "aria-label": "Crashes" },
                (0, jsx_runtime_1.h)("div", { className: "crash-list-head" },
                    rows.length,
                    " crash",
                    rows.length === 1 ? '' : 'es',
                    list.total > rows.length ? (0, jsx_runtime_1.h)("span", { className: "muted" },
                        " of ",
                        list.total) : null),
                rows.map((t) => ((0, jsx_runtime_1.h)(crashview_1.CrashCard, { key: t.id, row: t, selected: t.id === store_1.timeline.selectedID, currency: currency, onSelect: () => store.selectTimeline(t.id) })))),
            store_1.timeline.detail ? ((0, jsx_runtime_1.h)(crashview_1.CrashDetail, { t: store_1.timeline.detail, currency: currency, actions: (0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
                    (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", disabled: !canExport, onClick: () => store.exportPostmortem(store_1.timeline.detail.id, 'markdown'), title: canExport ? 'Download a paste-ready Markdown postmortem' : 'Postmortem export needs a GPU Lens Pro licence' },
                        "Export postmortem",
                        canExport ? null : (0, jsx_runtime_1.h)("span", { className: "pro-tag" }, "Pro")),
                    (0, jsx_runtime_1.h)("button", { className: "btn", disabled: !canExport, onClick: () => store.exportPostmortem(store_1.timeline.detail.id, 'json'), title: canExport ? 'Download the postmortem as JSON' : 'Postmortem export needs a GPU Lens Pro licence' }, "JSON")) })) : ((0, jsx_runtime_1.h)("div", { className: "card card-pad" },
                (0, jsx_runtime_1.h)("p", { className: "muted" }, "Select a crash to see its timeline.")))))));
}

  };
  __modules["live/types"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });

  };
  __modules["live/ui"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATE_LABEL = exports.CHECK_ICON = void 0;
exports.num = num;
exports.bytesPerSec = bytesPerSec;
exports.mib = mib;
exports.duration = duration;
exports.clock = clock;
exports.ago = ago;
exports.download = download;
exports.tone = tone;
exports.Badge = Badge;
exports.Meter = Meter;
exports.Stat = Stat;
exports.Empty = Empty;
exports.LineChart = LineChart;
exports.Sparkline = Sparkline;
exports.Heatmap = Heatmap;
exports.heatColor = heatColor;
const jsx_runtime_1 = require("../jsx-runtime");
// ---------- formatting ----------
function num(v, digits = 0, unit = '') {
    if (v === null || v === undefined || Number.isNaN(v))
        return '—';
    return v.toFixed(digits) + unit;
}
function bytesPerSec(v) {
    if (v === null || v === undefined)
        return '—';
    const u = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let i = 0;
    let x = v;
    while (x >= 1024 && i < u.length - 1) {
        x /= 1024;
        i++;
    }
    return `${x.toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}
function mib(v) {
    if (v === null || v === undefined)
        return '—';
    return v >= 1024 ? `${(v / 1024).toFixed(1)} GiB` : `${v.toFixed(0)} MiB`;
}
function duration(sec) {
    if (sec === null || sec === undefined)
        return '—';
    const s = Math.max(0, Math.round(sec));
    const d = Math.floor(s / 86400);
    const hh = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0)
        return `${d}d ${hh}h`;
    if (hh > 0)
        return `${hh}h ${m}m`;
    if (m > 0)
        return `${m}m ${s % 60}s`;
    return `${s}s`;
}
function clock(iso) {
    if (!iso)
        return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()))
        return '—';
    return d.toLocaleTimeString([], { hour12: false });
}
function ago(iso, nowMs) {
    if (!iso)
        return 'never';
    const t = new Date(iso).getTime();
    if (Number.isNaN(t))
        return 'never';
    const s = Math.max(0, (nowMs - t) / 1000);
    return s < 2 ? 'just now' : `${duration(s)} ago`;
}
function download(filename, text, mime = 'application/json') {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// ---------- status colour helpers ----------
function tone(v, warn, crit) {
    if (v === null || v === undefined)
        return 'muted';
    if (v >= crit)
        return 'critical';
    if (v >= warn)
        return 'warning';
    return 'healthy';
}
exports.CHECK_ICON = { pass: '✓', warn: '!', fail: '✕', skip: '–', info: 'i', pending: '…' };
exports.STATE_LABEL = {
    connected: 'Connected',
    degraded: 'Degraded',
    unreachable: 'Unreachable',
    not_found: 'Not found',
    disabled: 'Off',
    pending: 'Checking…',
    error: 'Error',
};
// ---------- small components (plain functions: they hold no state) ----------
function Badge(props) {
    return (0, jsx_runtime_1.h)("span", { className: `badge ${props.kind}` }, props.children);
}
function Meter(props) {
    const max = props.max || 100;
    const v = props.value;
    const pct = v === null || v === undefined ? 0 : Math.max(0, Math.min(100, (v / max) * 100));
    const t = tone(v, props.warn ?? 1e9, props.crit ?? 1e9);
    return ((0, jsx_runtime_1.h)("div", { className: "lv-meter", title: props.label },
        (0, jsx_runtime_1.h)("div", { className: `lv-meter-fill ${t === 'muted' ? 'muted' : t}`, style: { width: `${pct}%` } })));
}
function Stat(props) {
    return ((0, jsx_runtime_1.h)("div", { className: `lv-stat ${props.kind || ''}` },
        (0, jsx_runtime_1.h)("div", { className: "lv-stat-label" }, props.label),
        (0, jsx_runtime_1.h)("div", { className: "lv-stat-value" }, props.value),
        props.sub !== undefined && props.sub !== null && (0, jsx_runtime_1.h)("div", { className: "lv-stat-sub" }, props.sub)));
}
function Empty(props) {
    return ((0, jsx_runtime_1.h)("div", { className: "empty-state" },
        (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' } }, props.title),
        (0, jsx_runtime_1.h)("div", null, props.children)));
}
function niceMax(v) {
    if (v <= 0)
        return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const f = v / p;
    const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * p;
}
function LineChart(props) {
    const W = 760;
    const H = props.height || 190;
    const padL = 40;
    const padR = 12;
    const padT = 10;
    const padB = 22;
    const n = props.times.length;
    const flat = [];
    for (const s of props.series)
        for (const v of s.values)
            if (v !== null && v !== undefined)
                flat.push(v);
    if (n < 2 || flat.length === 0) {
        return ((0, jsx_runtime_1.h)("div", { className: "lv-chart-empty" }, props.empty || 'Collecting samples — the chart appears after the second refresh.'));
    }
    const yMin = props.yMin ?? 0;
    let yMax = props.yMax ?? niceMax(Math.max(...flat, props.threshold ? props.threshold.value : 0) * 1.08);
    if (yMax <= yMin)
        yMax = yMin + 1;
    const x = (i) => padL + (i / (n - 1)) * (W - padL - padR);
    const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));
    const labelIdx = [0, Math.floor((n - 1) / 2), n - 1];
    const paths = props.series.map((s) => {
        let d = '';
        let pen = false;
        s.values.forEach((v, i) => {
            if (v === null || v === undefined) {
                pen = false; // a gap, never a zero
                return;
            }
            d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
            pen = true;
        });
        return d.trim();
    });
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("svg", { className: "lv-chart", viewBox: `0 0 ${W} ${H}`, role: "img" },
            ticks.map((t) => ((0, jsx_runtime_1.h)("g", null,
                (0, jsx_runtime_1.h)("line", { x1: padL, x2: W - padR, y1: y(t), y2: y(t), stroke: "#263248", strokeWidth: "1" }),
                (0, jsx_runtime_1.h)("text", { x: padL - 6, y: y(t) + 3, textAnchor: "end", fontSize: "10", fill: "#64748b" }, t >= 100 || yMax > 20 ? t.toFixed(0) : t.toFixed(1))))),
            props.threshold && props.threshold.value >= yMin && props.threshold.value <= yMax && ((0, jsx_runtime_1.h)("g", null,
                (0, jsx_runtime_1.h)("line", { x1: padL, x2: W - padR, y1: y(props.threshold.value), y2: y(props.threshold.value), stroke: props.threshold.color || '#ef4444', strokeWidth: "1", strokeDasharray: "5 4" }),
                (0, jsx_runtime_1.h)("text", { x: W - padR, y: y(props.threshold.value) - 4, textAnchor: "end", fontSize: "10", fill: props.threshold.color || '#ef4444' }, props.threshold.label))),
            paths.map((d, i) => ((0, jsx_runtime_1.h)("path", { d: d, fill: "none", stroke: props.series[i].color, strokeWidth: "1.8", strokeLinejoin: "round", strokeDasharray: props.series[i].dashed ? '4 3' : undefined }))),
            labelIdx.map((i) => ((0, jsx_runtime_1.h)("text", { x: x(i), y: H - 6, textAnchor: i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', fontSize: "10", fill: "#64748b" }, clock(props.times[i]))))),
        props.series.length > 1 && ((0, jsx_runtime_1.h)("div", { className: "lv-legend" }, props.series.map((s) => ((0, jsx_runtime_1.h)("span", null,
            (0, jsx_runtime_1.h)("i", { style: { background: s.color } }),
            s.name)))))));
}
function Sparkline(props) {
    const W = props.width || 120;
    const H = props.height || 28;
    const vals = props.values.filter((v) => v !== null && v !== undefined);
    if (vals.length < 2)
        return (0, jsx_runtime_1.h)("svg", { className: "lv-spark", viewBox: `0 0 ${W} ${H}` });
    const max = props.max ?? Math.max(1, ...vals);
    let d = '';
    let pen = false;
    props.values.forEach((v, i) => {
        if (v === null || v === undefined) {
            pen = false;
            return;
        }
        const px = (i / (props.values.length - 1)) * (W - 2) + 1;
        const py = H - 2 - (Math.min(v, max) / max) * (H - 4);
        d += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)} `;
        pen = true;
    });
    return ((0, jsx_runtime_1.h)("svg", { className: "lv-spark", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" },
        (0, jsx_runtime_1.h)("path", { d: d.trim(), fill: "none", stroke: props.color || '#38bdf8', strokeWidth: "1.5", strokeLinejoin: "round" })));
}
// Heat map: one row per GPU, one column per history sample. `idx` selects util(0) / vram(1) / temp(2) / power(3).
function Heatmap(props) {
    const cols = Math.min(props.maxCols || 120, props.points.length);
    if (cols < 2 || props.rows.length === 0) {
        return (0, jsx_runtime_1.h)("div", { className: "lv-chart-empty" }, "Collecting samples\u2026");
    }
    const pts = props.points.slice(-cols);
    const cw = 760 / cols;
    const rh = 18;
    const H = props.rows.length * rh + 4;
    const color = (v) => {
        if (v === undefined || v === null)
            return '#1b2436';
        const f = Math.max(0, Math.min(1, v / props.max));
        return heatColor(f);
    };
    return ((0, jsx_runtime_1.h)("div", { className: "lv-heat-wrap" },
        (0, jsx_runtime_1.h)("div", { className: "lv-heat-labels", style: { height: `${H}px` } }, props.rows.map((r) => ((0, jsx_runtime_1.h)("div", { style: { height: `${rh}px` } }, r.label)))),
        (0, jsx_runtime_1.h)("svg", { className: "lv-heat", viewBox: `0 0 760 ${H}`, preserveAspectRatio: "none", style: { height: `${H}px` } }, props.rows.map((r, ri) => pts.map((p, ci) => {
            const v = p.g[r.id] ? p.g[r.id][props.idx] : undefined;
            return (0, jsx_runtime_1.h)("rect", { x: ci * cw, y: ri * rh + 2, width: cw + 0.4, height: rh - 2, fill: color(v) });
        })))));
}
// Heat-map ramp in the GPU Lens palette: deep green (idle) → green → yellow → orange → coral (saturated).
const HEAT_STOPS = [
    [0, [31, 61, 51]],
    [0.35, [99, 199, 165]],
    [0.65, [242, 201, 76]],
    [0.85, [240, 137, 60]],
    [1, [239, 106, 91]],
];
function heatColor(f) {
    for (let i = 1; i < HEAT_STOPS.length; i++) {
        const [p1, c1] = HEAT_STOPS[i];
        const [p0, c0] = HEAT_STOPS[i - 1];
        if (f <= p1) {
            const t = (f - p0) / (p1 - p0 || 1);
            const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
            return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
        }
    }
    return 'rgb(239, 106, 91)';
}

  };
  __modules["live/views_a"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verdictClass = verdictClass;
exports.renderCommandCenter = renderCommandCenter;
exports.stateKind = stateKind;
exports.renderPreflight = renderPreflight;
exports.renderGPUs = renderGPUs;
exports.renderHost = renderHost;
// Command center, preflight, GPU and host views of the live console.
const jsx_runtime_1 = require("../jsx-runtime");
const ui_1 = require("./ui");
// Chart palette (ink theme values; styles.css re-tunes them for the paper theme). Names are kept for readability:
// blue = signature green, indigo = yellow, green = sky.
const C = { blue: '#63c7a5', indigo: '#f2c94c', green: '#8ab9dc', amber: '#f0893c', red: '#ef6a5b', purple: '#b9a3ec', slate: '#85806f' };
function sevKind(s) {
    return s === 'critical' ? 'critical' : s === 'warning' ? 'warning' : s === 'inconclusive' ? 'inconclusive' : 'healthy';
}
function verdictClass(v) {
    return v === 'ready' ? 'healthy' : v === 'degraded' ? 'warning' : v === 'blocked' ? 'critical' : 'inconclusive';
}
function renderCommandCenter(L, s, go, openSimulation) {
    const ov = s.overview;
    const pts = L.history;
    const times = pts.map((p) => p.t);
    const th = s.thresholds;
    const gpus = s.gpus;
    const fresh = gpus.filter((g) => !g.is_stale).length;
    const counts = ov?.active_incident_counts || { critical: 0, warning: 0, inconclusive: 0 };
    const cap = ov?.capacity_summary;
    const connected = s.sources.filter((x) => x.state === 'connected' || x.state === 'degraded').length;
    const enabled = s.sources.filter((x) => x.enabled).length;
    const latest = pts.length ? pts[pts.length - 1] : null;
    const maxTemp = gpus.reduce((m, g) => {
        const t = g.latest.gpu_temp_celsius;
        return t === null || t === undefined ? m : m === null ? t : Math.max(m, t);
    }, null);
    const power = gpus.reduce((a, g) => a + (g.latest.power_usage_watts || 0), 0);
    const havePower = gpus.some((g) => g.latest.power_usage_watts !== null);
    const incidents = ov?.active_incidents || [];
    // No GPU anywhere yet: one calm card that says what was checked and what to do next. No empty tiles or charts.
    if (gpus.length === 0 && s.status.tick > 0) {
        return ((0, jsx_runtime_1.h)("div", { className: "card empty-card empty-wide" },
            (0, jsx_runtime_1.h)("h2", { className: "card-title" }, "No GPU data on this machine yet"),
            (0, jsx_runtime_1.h)("p", { className: "muted" }, "GPU Lens checked every source it knows. None returned GPU data, so nothing is shown as healthy."),
            (0, jsx_runtime_1.h)("table", { className: "plain-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", { scope: "col", style: { width: '32%' } }, "Source"),
                        (0, jsx_runtime_1.h)("th", { scope: "col" }, "Result"))),
                (0, jsx_runtime_1.h)("tbody", null, s.sources.map((src) => ((0, jsx_runtime_1.h)("tr", { key: src.id },
                    (0, jsx_runtime_1.h)("td", null, src.name),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("span", { className: 'src-state ' + stateKind(src.state) }, src.enabled ? (ui_1.STATE_LABEL[src.state] || src.state) : 'Switched off'),
                        src.detail ? (0, jsx_runtime_1.h)("span", { className: "muted" },
                            " \u00B7 ",
                            src.detail) : null)))))),
            (0, jsx_runtime_1.h)("h3", { className: "card-subtitle" }, "Pick a way forward"),
            (0, jsx_runtime_1.h)("div", { className: "option-row" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("strong", null, "Connect a GPU source"),
                    (0, jsx_runtime_1.h)("span", null, "Point GPU Lens at a DCGM exporter, Prometheus or a Kubernetes API.")),
                (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", onClick: () => go('connections') }, "Connect a source")),
            (0, jsx_runtime_1.h)("div", { className: "option-row" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("strong", null, "Run the test lab"),
                    (0, jsx_runtime_1.h)("span", null, "A clearly labelled synthetic 8-GPU cluster appears here within seconds. No GPU needed."),
                    (0, jsx_runtime_1.h)("code", { className: "cmd" }, "python scripts/live_lab.py")),
                (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => copyText('python scripts/live_lab.py') }, "Copy command")),
            openSimulation ? ((0, jsx_runtime_1.h)("div", { className: "option-row" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("strong", null, "Explore a demo scenario"),
                    (0, jsx_runtime_1.h)("span", null, "Seven recorded scenarios, including a GPU crash with its full timeline.")),
                (0, jsx_runtime_1.h)("button", { className: "btn", onClick: openSimulation }, "Open the demo"))) : null,
            (0, jsx_runtime_1.h)("p", { className: "muted small" },
                "Want the detail behind each result? ",
                (0, jsx_runtime_1.h)("button", { className: "link-btn", onClick: () => go('preflight') }, "See every check"))));
    }
    return ((0, jsx_runtime_1.h)("div", { className: "stack" },
        (0, jsx_runtime_1.h)("div", { className: "stat-row" },
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "GPUs monitored", value: gpus.length, sub: `${fresh} fresh · ${gpus.length - fresh} stale`, kind: gpus.length - fresh > 0 ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Mean utilization", value: (0, ui_1.num)(latest?.util, 1, '%'), sub: `VRAM ${(0, ui_1.num)(latest?.fb, 1, '%')} used` }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Open incidents", value: counts.critical + counts.warning + counts.inconclusive, sub: `${counts.critical} critical · ${counts.warning} warning · ${counts.inconclusive} inconclusive`, kind: counts.critical ? 'critical' : counts.warning ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Hottest GPU", value: (0, ui_1.num)(maxTemp, 0, '°C'), sub: havePower ? `${(0, ui_1.num)(power, 0, ' W')} drawn by all GPUs` : `warn ${th.temp_warning_celsius}° · crit ${th.temp_critical_celsius}°`, kind: (0, ui_1.tone)(maxTemp, th.temp_warning_celsius, th.temp_critical_celsius) }),
            cap ? (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Free to allocate", value: `${cap.total_free_allocatable_gpus} of ${cap.total_allocatable_gpus}`, sub: `${cap.pending_requested_gpus} requested by pending pods` }) : null),
        (0, jsx_runtime_1.h)("div", { className: "lv-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Utilization & VRAM"),
                    (0, jsx_runtime_1.h)("span", { className: "lv-note" },
                        pts.length,
                        " samples this session")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, yMax: 100, series: [
                        { name: 'GPU util %', color: C.blue, values: pts.map((p) => p.util) },
                        { name: 'VRAM used %', color: C.indigo, values: pts.map((p) => p.fb) },
                    ] })),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Hottest GPU temperature"),
                    (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "\u00B0C")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, yMin: 20, series: [{ name: 'max temp', color: C.amber, values: pts.map((p) => p.temp_max) }], threshold: { value: th.temp_critical_celsius, label: `critical ${th.temp_critical_celsius}°C` } })),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Total GPU power"),
                    (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "watts")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, series: [{ name: 'power', color: C.green, values: pts.map((p) => p.power) }] })),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Open incidents over time"),
                    (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "count")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, series: [
                        { name: 'critical', color: C.red, values: pts.map((p) => p.crit) },
                        { name: 'warning', color: C.amber, values: pts.map((p) => p.warn) },
                    ] }))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Per-GPU utilization"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "one row per GPU \u00B7 idle \u2192 saturated")),
            (0, jsx_runtime_1.h)(ui_1.Heatmap, { rows: gpus.map((g) => ({ id: g.uuid, label: `${g.node_name.length > 18 ? '…' + g.node_name.slice(-17) : g.node_name}/gpu${g.device_index}` })), points: pts, idx: 0, max: 100 })),
        (0, jsx_runtime_1.h)("div", { className: "lv-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Open incidents"),
                    (0, jsx_runtime_1.h)("button", { className: "link-btn", onClick: () => go('incidents') }, "View all")),
                incidents.length === 0 ? ((0, jsx_runtime_1.h)("p", { className: "muted" }, "No rule is firing. All six deterministic rules ran this cycle with the thresholds in Rules & thresholds.")) : (incidents.slice(0, 6).map((inc) => ((0, jsx_runtime_1.h)("div", { className: "lv-row", key: inc.id },
                    (0, jsx_runtime_1.h)(ui_1.Badge, { kind: sevKind(inc.severity) }, inc.severity),
                    (0, jsx_runtime_1.h)("div", { style: { flex: '1' } },
                        (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600 } }, inc.title),
                        (0, jsx_runtime_1.h)("div", { className: "lv-note mono" }, inc.rule_id))))))),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Sources"),
                    (0, jsx_runtime_1.h)("button", { className: "link-btn", onClick: () => go('sources') }, "Manage")),
                s.sources.map((src) => ((0, jsx_runtime_1.h)("div", { className: "lv-row", key: src.id },
                    (0, jsx_runtime_1.h)("span", { className: `lv-dot ${src.state}` }),
                    (0, jsx_runtime_1.h)("div", { style: { flex: '1', minWidth: '0' } },
                        (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600 } }, src.name),
                        (0, jsx_runtime_1.h)("div", { className: "lv-note" }, src.detail)),
                    (0, jsx_runtime_1.h)("span", { className: 'src-state ' + stateKind(src.state) }, ui_1.STATE_LABEL[src.state] || src.state))))))));
}
function copyText(text) {
    try {
        void navigator.clipboard.writeText(text);
    }
    catch {
        /* clipboard needs a secure context; the command stays visible to copy by hand */
    }
}
function stateKind(st) {
    switch (st) {
        case 'connected': return 'healthy';
        case 'degraded': return 'warning';
        case 'unreachable':
        case 'error': return 'critical';
        case 'not_found': return 'inconclusive';
        default: return 'info';
    }
}
function renderPreflight(L, s, recheck) {
    const pf = s.preflight;
    const sum = pf.summary || {};
    const now = Date.now();
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "lv-stat-grid" },
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Passed", value: sum.pass || 0, kind: "" }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Warnings", value: sum.warn || 0, kind: sum.warn ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Failed", value: sum.fail || 0, kind: sum.fail ? 'critical' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Notes / skipped", value: `${sum.info || 0} / ${sum.skip || 0}`, sub: "skipped = needs a source that is not connected" })),
        (0, jsx_runtime_1.h)("div", { className: "lv-toolbar" },
            (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", disabled: L.busy !== '', onClick: recheck }, L.busy === 'recheck' ? 'Checking…' : 'Re-check everything now'),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" },
                "Evaluated ",
                (0, ui_1.ago)(pf.generated_at, now),
                " from live collector state. Checks marked \u201Cskipped\u201D need a source that is not connected.")),
        pf.groups.map((g) => ((0, jsx_runtime_1.h)("div", { className: "panel", key: g.id },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, g.title),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" },
                    g.checks.filter((c) => c.status === 'pass').length,
                    "/",
                    g.checks.length,
                    " passed")),
            g.checks.map((c) => ((0, jsx_runtime_1.h)("div", { className: `lv-check ${c.status}`, key: c.id },
                (0, jsx_runtime_1.h)("span", { className: `lv-check-icon ${c.status}` }, ui_1.CHECK_ICON[c.status] || '?'),
                (0, jsx_runtime_1.h)("div", { style: { flex: '1' } },
                    (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600 } },
                        c.title,
                        c.latency_ms !== null && c.latency_ms !== undefined && (0, jsx_runtime_1.h)("span", { className: "lv-note mono" },
                            " \u00B7 ",
                            c.latency_ms.toFixed(0),
                            " ms")),
                    (0, jsx_runtime_1.h)("div", { className: "lv-note" }, c.detail),
                    c.hint && c.status !== 'pass' && (0, jsx_runtime_1.h)("div", { className: "lv-hint" },
                        "\u2192 ",
                        c.hint)),
                (0, jsx_runtime_1.h)("span", { className: "lv-check-status" }, c.status)))))))));
}
function gpuHist(L, uuid, idx) {
    return L.history.slice(-90).map((p) => (p.g[uuid] ? p.g[uuid][idx] : null));
}
function gpuMatches(g, f) {
    if (f.node !== 'all' && g.node_name !== f.node)
        return false;
    if (f.status === 'issues' && !g.worst_severity)
        return false;
    if (f.status === 'stale' && !g.is_stale)
        return false;
    if (f.status === 'idle' && !((g.latest.gpu_util_percent ?? 100) < 5))
        return false;
    if (f.q.trim()) {
        const q = f.q.toLowerCase();
        const hay = `${g.uuid} ${g.node_name} ${g.model_name} ${g.allocated_pod} ${g.allocated_namespace} gpu${g.device_index}`.toLowerCase();
        if (!hay.includes(q))
            return false;
    }
    return true;
}
const SEV_ORDER = { critical: 0, warning: 1, inconclusive: 2, info: 3, '': 4 };
function renderGPUs(L, s, f, setF, openUUID, setOpen) {
    const nodes = Array.from(new Set(s.gpus.map((g) => g.node_name))).sort();
    let list = s.gpus.filter((g) => gpuMatches(g, f));
    const val = (g) => {
        switch (f.sort) {
            case 'util': return -(g.latest.gpu_util_percent ?? -1);
            case 'temp': return -(g.latest.gpu_temp_celsius ?? -1);
            case 'vram': return -(g.fb_used_percent ?? -1);
            case 'power': return -(g.latest.power_usage_watts ?? -1);
            case 'severity': return SEV_ORDER[g.worst_severity || ''] ?? 4;
            default: return 0;
        }
    };
    list = list.slice().sort((a, b) => val(a) - val(b) || a.node_name.localeCompare(b.node_name) || a.device_index - b.device_index);
    const th = s.thresholds;
    if (s.gpus.length === 0) {
        return ((0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No GPUs reported yet" },
                "GPU Lens has not received telemetry from any source. Open ",
                (0, jsx_runtime_1.h)("b", null, "Sources \u2192 Checks"),
                " to see what is missing, or start the Live Lab emulator (",
                (0, jsx_runtime_1.h)("span", { className: "mono" }, "python3 scripts/live_lab.py"),
                ") to try the console without hardware.")));
    }
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "lv-toolbar" },
            (0, jsx_runtime_1.h)("input", { className: "lv-input", placeholder: "Search GPU, node, pod, UUID\u2026", value: f.q, onInput: (e) => setF({ ...f, q: e.target.value }) }),
            (0, jsx_runtime_1.h)("select", { className: "scenario-select", value: f.node, onChange: (e) => setF({ ...f, node: e.target.value }) },
                (0, jsx_runtime_1.h)("option", { value: "all", selected: f.node === 'all' }, "All nodes"),
                nodes.map((n) => (0, jsx_runtime_1.h)("option", { value: n, selected: f.node === n }, n))),
            (0, jsx_runtime_1.h)("select", { className: "scenario-select", value: f.status, onChange: (e) => setF({ ...f, status: e.target.value }) }, [['all', 'All states'], ['issues', 'With incidents'], ['stale', 'Stale telemetry'], ['idle', 'Idle (<5% util)']].map(([v, l]) => ((0, jsx_runtime_1.h)("option", { value: v, selected: f.status === v }, l)))),
            (0, jsx_runtime_1.h)("select", { className: "scenario-select", value: f.sort, onChange: (e) => setF({ ...f, sort: e.target.value }) }, [['index', 'Sort: node / index'], ['severity', 'Sort: severity'], ['util', 'Sort: utilization'], ['temp', 'Sort: temperature'], ['vram', 'Sort: VRAM'], ['power', 'Sort: power']].map(([v, l]) => ((0, jsx_runtime_1.h)("option", { value: v, selected: f.sort === v }, l)))),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" },
                list.length,
                " of ",
                s.gpus.length,
                " GPUs")),
        (0, jsx_runtime_1.h)("div", { className: "lv-gpu-grid" }, list.map((g) => {
            const m = g.latest;
            const open = openUUID === g.uuid;
            const pctPower = m.power_usage_watts !== null && g.power_limit_watts > 0 ? (m.power_usage_watts / g.power_limit_watts) * 100 : null;
            return ((0, jsx_runtime_1.h)("div", { className: `lv-gpu ${g.worst_severity || ''} ${g.is_stale ? 'stale' : ''}`, key: g.uuid },
                (0, jsx_runtime_1.h)("div", { className: "lv-gpu-head" },
                    (0, jsx_runtime_1.h)("div", null,
                        (0, jsx_runtime_1.h)("div", { style: { fontWeight: 700 } },
                            g.node_name,
                            " \u00B7 GPU ",
                            g.device_index),
                        (0, jsx_runtime_1.h)("div", { className: "lv-note" },
                            g.model_name || 'Unknown model',
                            g.mig_profile ? ` · MIG ${g.mig_profile}` : '')),
                    (0, jsx_runtime_1.h)("div", { className: "lv-badges" },
                        g.worst_severity && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: sevKind(g.worst_severity) }, g.worst_severity),
                        g.is_stale && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "inconclusive" },
                            "stale ",
                            (0, ui_1.duration)(g.staleness_seconds)),
                        g.emulated && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "emulated"))),
                (0, jsx_runtime_1.h)("div", { className: "lv-workload" }, g.allocated_pod
                    ? (0, jsx_runtime_1.h)("span", null,
                        (0, jsx_runtime_1.h)("b", null,
                            g.allocated_namespace,
                            "/",
                            g.allocated_pod),
                        g.allocated_container ? ` · ${g.allocated_container}` : '')
                    : (0, jsx_runtime_1.h)("span", { className: "lv-note" }, g.mapping_status === 'mapped' ? 'No workload assigned' : `Workload mapping: ${g.mapping_status || 'unknown'}`)),
                (0, jsx_runtime_1.h)("div", { className: "lv-metric" },
                    (0, jsx_runtime_1.h)("span", null, "Utilization"),
                    (0, jsx_runtime_1.h)("b", null, (0, ui_1.num)(m.gpu_util_percent, 0, '%')),
                    (0, jsx_runtime_1.h)(ui_1.Meter, { value: m.gpu_util_percent }),
                    (0, jsx_runtime_1.h)(ui_1.Sparkline, { values: gpuHist(L, g.uuid, 0), max: 100, color: C.blue })),
                (0, jsx_runtime_1.h)("div", { className: "lv-metric" },
                    (0, jsx_runtime_1.h)("span", null, "VRAM"),
                    (0, jsx_runtime_1.h)("b", null, (0, ui_1.num)(g.fb_used_percent, 0, '%')),
                    (0, jsx_runtime_1.h)(ui_1.Meter, { value: g.fb_used_percent, warn: th.fb_memory_warning_percent, crit: 101 }),
                    (0, jsx_runtime_1.h)(ui_1.Sparkline, { values: gpuHist(L, g.uuid, 1), max: 100, color: C.indigo })),
                (0, jsx_runtime_1.h)("div", { className: "lv-metric" },
                    (0, jsx_runtime_1.h)("span", null, "Temperature"),
                    (0, jsx_runtime_1.h)("b", null, (0, ui_1.num)(m.gpu_temp_celsius, 0, '°C')),
                    (0, jsx_runtime_1.h)(ui_1.Meter, { value: m.gpu_temp_celsius, max: 100, warn: th.temp_warning_celsius, crit: th.temp_critical_celsius }),
                    (0, jsx_runtime_1.h)(ui_1.Sparkline, { values: gpuHist(L, g.uuid, 2), color: C.amber })),
                (0, jsx_runtime_1.h)("div", { className: "lv-metric" },
                    (0, jsx_runtime_1.h)("span", null, "Power"),
                    (0, jsx_runtime_1.h)("b", null, (0, ui_1.num)(m.power_usage_watts, 0, 'W')),
                    (0, jsx_runtime_1.h)(ui_1.Meter, { value: pctPower, warn: th.power_cap_warning_percent, crit: 101 }),
                    (0, jsx_runtime_1.h)(ui_1.Sparkline, { values: gpuHist(L, g.uuid, 3), color: C.green })),
                g.throttle_reasons && g.throttle_reasons.length > 0 && ((0, jsx_runtime_1.h)("div", { className: "lv-throttle" },
                    "Throttling: ",
                    g.throttle_reasons.join(', '))),
                (0, jsx_runtime_1.h)("div", { className: "lv-gpu-foot" },
                    (0, jsx_runtime_1.h)("span", { className: "lv-note mono" },
                        g.uuid.slice(0, 22),
                        "\u2026"),
                    (0, jsx_runtime_1.h)("button", { className: "btn", onClick: () => setOpen(open ? '' : g.uuid) }, open ? 'Hide details' : 'Details')),
                open && renderGPUDetail(g)));
        }))));
}
const NOT_EXPORTED = '— (not exported)';
// metricCell shows a value only when one of this GPU's sources really publishes the metric. A missing metric is
// never rendered as 0 (nvidia-smi, for example, has no Xid or PCIe-replay counters) and never as "undefined".
function metricCell(g, metric, value, fmt = (v) => v) {
    const exported = g.exported_metrics;
    const known = Array.isArray(exported) && exported.some((x) => x.indexOf('DCGM_') === 0);
    if (known && exported.indexOf(metric) < 0)
        return NOT_EXPORTED;
    if (value === null || value === undefined)
        return NOT_EXPORTED;
    return fmt(value);
}
function renderGPUDetail(g) {
    const m = g.latest;
    const rows = [
        ['UUID', g.uuid], ['PCI bus', g.pci_bus_id || '—'], ['Driver', g.driver_version || '—'], ['P-state', g.pstate || '—'],
        ['Memory total', (0, ui_1.mib)(g.total_memory_mib || null)], ['VRAM used / free', `${(0, ui_1.mib)(m.fb_used_mib)} / ${(0, ui_1.mib)(m.fb_free_mib)}`],
        ['Memory copy util', metricCell(g, 'DCGM_FI_DEV_MEM_COPY_UTIL', m.mem_copy_util_percent, (v) => (0, ui_1.num)(v, 0, '%'))],
        ['Memory (HBM) temp', metricCell(g, 'DCGM_FI_DEV_MEMORY_TEMP', m.memory_temp_celsius, (v) => (0, ui_1.num)(v, 0, '°C'))],
        ['Power limit', g.power_limit_watts ? `${g.power_limit_watts} W` : '—'], ['Fan', g.fan_speed_percent === null || g.fan_speed_percent === undefined ? '—' : `${g.fan_speed_percent}%`],
        ['PCIe link', g.pcie ? `Gen${g.pcie.gen_current}/${g.pcie.gen_max} · x${g.pcie.width_current}/${g.pcie.width_max}` : '—'],
        ['XID error', metricCell(g, 'DCGM_FI_DEV_XID_ERRORS', m.xid_error_code)], ['PCIe replays', metricCell(g, 'DCGM_FI_DEV_PCIE_REPLAY_COUNTER', m.pcie_replay_counter)],
        ['ECC double-bit', metricCell(g, 'DCGM_FI_DEV_ECC_DBE_VOL_TOTAL', m.ecc_dbe_vol_total)], ['ECC single-bit', metricCell(g, 'DCGM_FI_DEV_ECC_SBE_VOL_TOTAL', m.ecc_sbe_vol_total)],
        ['Row-remap failure', metricCell(g, 'DCGM_FI_DEV_ROW_REMAP_FAILURE', m.row_remap_failure)],
        ['Thermal violation', metricCell(g, 'DCGM_FI_DEV_THERMAL_VIOLATION', m.thermal_violation_ns, (v) => `${v} ns`)],
        ['Reported by', (g.sources || []).join(', ') || '—'], ['Samples this session', g.sample_count], ['Incidents', (g.incident_ids || []).join(', ') || 'none'],
    ];
    return ((0, jsx_runtime_1.h)("div", { className: "lv-detail" },
        (0, jsx_runtime_1.h)("table", { className: "lv-kv" },
            (0, jsx_runtime_1.h)("tbody", null, rows.map(([k, v]) => (0, jsx_runtime_1.h)("tr", null,
                (0, jsx_runtime_1.h)("td", null, k),
                (0, jsx_runtime_1.h)("td", { className: "mono" }, v))))),
        g.processes && g.processes.length > 0 && ((0, jsx_runtime_1.h)("div", { style: { marginTop: '8px' } },
            (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginBottom: '4px' } }, "Compute processes"),
            g.processes.map((p) => (0, jsx_runtime_1.h)("div", { className: "mono", style: { fontSize: '12px' } },
                "PID ",
                p.pid,
                " \u00B7 ",
                p.name,
                " \u00B7 ",
                (0, ui_1.mib)(p.used_memory_mib))))),
        (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginTop: '6px' } }, "\u201C\u2014 (not exported)\u201D means the source does not publish that metric; GPU Lens never shows a missing metric as zero.")));
}
function renderHost(L, s) {
    const host = s.host;
    if (!host || !host.supported) {
        return ((0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)(ui_1.Empty, { title: "Host vitals are not available" }, s.config.host_vitals_enabled
                ? 'This platform does not expose /proc and /sys (host vitals need Linux). GPU telemetry is unaffected.'
                : 'Host vitals are switched off in Connections.')));
    }
    const pts = L.history;
    const times = pts.map((p) => p.t);
    const cpus = host.logical_cpus || 1;
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "lv-stat-grid" },
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "CPU", value: (0, ui_1.num)(host.cpu_percent, 1, '%'), sub: `${cpus} logical CPUs · iowait ${(0, ui_1.num)(host.cpu_iowait_percent, 1, '%')}`, kind: (0, ui_1.tone)(host.cpu_percent, 85, 95) }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Load (1/5/15 min)", value: `${(0, ui_1.num)(host.load1, 2)} / ${(0, ui_1.num)(host.load5, 2)} / ${(0, ui_1.num)(host.load15, 2)}`, sub: host.load1 !== null && host.load1 > cpus ? 'above CPU count' : 'within CPU count', kind: host.load1 !== null && host.load1 > cpus ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Memory", value: (0, ui_1.num)(host.mem_used_percent, 1, '%'), sub: `${(0, ui_1.mib)(host.mem_available_mib)} available of ${(0, ui_1.mib)(host.mem_total_mib)}`, kind: (0, ui_1.tone)(host.mem_used_percent, 85, 95) }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Swap", value: host.swap_total_mib ? (0, ui_1.mib)(host.swap_used_mib) : 'none', sub: host.swap_total_mib ? `of ${(0, ui_1.mib)(host.swap_total_mib)}` : 'no swap configured' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: `Disk ${host.disk_path || ''}`, value: (0, ui_1.num)(host.disk_used_percent, 1, '%'), sub: host.disk_total_gib !== null ? `${(0, ui_1.num)(host.disk_total_gib, 0)} GiB total` : '', kind: (0, ui_1.tone)(host.disk_used_percent, 85, 95) }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Network", value: `↓ ${(0, ui_1.bytesPerSec)(host.net_rx_bytes_per_sec)}`, sub: `↑ ${(0, ui_1.bytesPerSec)(host.net_tx_bytes_per_sec)}` }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Uptime", value: (0, ui_1.duration)(host.uptime_seconds), sub: host.in_container ? 'inside a container' : 'bare metal / VM' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "NVIDIA driver", value: host.nvidia_driver_version || 'not detected', sub: `${host.pci_gpus.length} NVIDIA PCI device(s)` })),
        (0, jsx_runtime_1.h)("div", { className: "lv-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Host CPU %")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, yMax: 100, series: [{ name: 'CPU', color: C.blue, values: pts.map((p) => p.cpu) }], height: 150 })),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Host memory %")),
                (0, jsx_runtime_1.h)(ui_1.LineChart, { times: times, yMax: 100, series: [{ name: 'Memory', color: C.purple, values: pts.map((p) => p.mem) }], height: 150 }))),
        (0, jsx_runtime_1.h)("div", { className: "lv-grid-2" },
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "System")),
                (0, jsx_runtime_1.h)("table", { className: "lv-kv" },
                    (0, jsx_runtime_1.h)("tbody", null, [
                        ['Hostname', host.hostname], ['OS', `${host.platform || host.os} (${host.arch})`], ['Kernel', host.kernel || '—'], ['CPU model', host.cpu_model || '—'],
                        ['Pressure (PSI, 10 s)', host.pressure ? `cpu ${(0, ui_1.num)(host.pressure.cpu_some_avg10, 2)} · mem ${(0, ui_1.num)(host.pressure.memory_some_avg10, 2)} · io ${(0, ui_1.num)(host.pressure.io_some_avg10, 2)}` : 'not available'],
                    ].map(([k, v]) => (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("td", null, k),
                        (0, jsx_runtime_1.h)("td", { className: "mono" }, v)))))),
            (0, jsx_runtime_1.h)("div", { className: "panel" },
                (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                    (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "GPU Lens process")),
                (0, jsx_runtime_1.h)("table", { className: "lv-kv" },
                    (0, jsx_runtime_1.h)("tbody", null, [
                        ['PID', host.process.pid], ['Runtime', host.process.runtime], ['Uptime', (0, ui_1.duration)(host.process.uptime_seconds)],
                        ['Memory', (0, ui_1.mib)(host.process.memory_mib)], ['Workers', host.process.workers],
                    ].map(([k, v]) => (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("td", null, k),
                        (0, jsx_runtime_1.h)("td", { className: "mono" }, v))))))),
        host.pci_gpus.length > 0 && ((0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "NVIDIA devices on the PCI bus")),
            (0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "Address"),
                        (0, jsx_runtime_1.h)("th", null, "Device ID"),
                        (0, jsx_runtime_1.h)("th", null, "Class"),
                        (0, jsx_runtime_1.h)("th", null, "Kernel driver"))),
                (0, jsx_runtime_1.h)("tbody", null, host.pci_gpus.map((d) => (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, d.address),
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        d.vendor_id,
                        ":",
                        d.device_id),
                    (0, jsx_runtime_1.h)("td", null, d.class),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, d.driver || 'none bound'))))))),
        host.notes && host.notes.length > 0 && (0, jsx_runtime_1.h)("div", { className: "panel" }, host.notes.map((n) => (0, jsx_runtime_1.h)("div", { className: "lv-note" },
            "\u2022 ",
            n)))));
}

  };
  __modules["live/views_b"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderWorkloads = renderWorkloads;
exports.renderSources = renderSources;
exports.draftFromConfig = draftFromConfig;
exports.buildConfigPatch = buildConfigPatch;
exports.renderConnections = renderConnections;
exports.renderThresholds = renderThresholds;
exports.renderActivity = renderActivity;
// Workloads, sources, connections, thresholds, activity and incidents views of the live console.
const jsx_runtime_1 = require("../jsx-runtime");
const ui_1 = require("./ui");
const views_a_1 = require("./views_a");
function renderWorkloads(s) {
    const { nodes, pods, events, processes } = s;
    const k8s = s.sources.find((x) => x.id === 'kubernetes');
    const k8sUp = !!k8s && (k8s.state === 'connected' || k8s.state === 'degraded');
    return ((0, jsx_runtime_1.h)("div", null,
        !k8sUp && ((0, jsx_runtime_1.h)("div", { className: "blindspot-box" },
            (0, jsx_runtime_1.h)("strong", null, "No Kubernetes connection."),
            " Nodes and workloads below are inferred from GPU telemetry only (host processes), so scheduling, pending-pod and pod-attribution findings are unavailable. ",
            k8s?.hint)),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Nodes"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, nodes.length)),
            nodes.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No nodes" }, "No GPU nodes have been discovered yet.") : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "Node"),
                        (0, jsx_runtime_1.h)("th", null, "Model"),
                        (0, jsx_runtime_1.h)("th", null, "Ready"),
                        (0, jsx_runtime_1.h)("th", null, "Schedulable"),
                        (0, jsx_runtime_1.h)("th", null, "GPUs (alloc / allocatable / capacity)"),
                        (0, jsx_runtime_1.h)("th", null, "Conditions"))),
                (0, jsx_runtime_1.h)("tbody", null, nodes.map((n) => ((0, jsx_runtime_1.h)("tr", { key: n.name },
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, n.name),
                    (0, jsx_runtime_1.h)("td", null, n.gpu_model || '—'),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)(ui_1.Badge, { kind: n.ready ? 'healthy' : 'critical' }, n.ready ? 'Ready' : 'NotReady')),
                    (0, jsx_runtime_1.h)("td", null, n.schedulable ? 'yes' : (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "warning" }, "cordoned")),
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        n.gpu_allocated,
                        " / ",
                        n.gpu_allocatable,
                        " / ",
                        n.gpu_capacity),
                    (0, jsx_runtime_1.h)("td", null, (n.conditions || []).filter((c) => c.status === 'True' && c.type !== 'Ready').map((c) => (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "warning" }, c.type)))))))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "GPU workloads"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, pods.length)),
            pods.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No GPU workloads" }, "No pod or host process is holding a GPU right now.") : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "Workload"),
                        (0, jsx_runtime_1.h)("th", null, "Owner"),
                        (0, jsx_runtime_1.h)("th", null, "Phase"),
                        (0, jsx_runtime_1.h)("th", null, "Node"),
                        (0, jsx_runtime_1.h)("th", null, "GPUs"),
                        (0, jsx_runtime_1.h)("th", null, "Running for"),
                        (0, jsx_runtime_1.h)("th", null, "Restarts"),
                        (0, jsx_runtime_1.h)("th", null, "Detail"))),
                (0, jsx_runtime_1.h)("tbody", null, pods.map((p) => ((0, jsx_runtime_1.h)("tr", { key: p.uid || p.namespace + p.name },
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        p.namespace,
                        "/",
                        p.name),
                    (0, jsx_runtime_1.h)("td", null, p.owner_kind ? `${p.owner_kind}/${p.owner_name}` : '—'),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)(ui_1.Badge, { kind: p.phase === 'Running' ? 'healthy' : p.phase === 'Pending' ? 'warning' : p.phase === 'Failed' ? 'critical' : 'info' }, p.phase)),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.node_name || '—'),
                    (0, jsx_runtime_1.h)("td", null, p.requested_gpus),
                    (0, jsx_runtime_1.h)("td", null, p.started_at ? (0, ui_1.duration)((Date.now() - new Date(p.started_at).getTime()) / 1000) : '—'),
                    (0, jsx_runtime_1.h)("td", null, p.restart_count),
                    (0, jsx_runtime_1.h)("td", { className: "lv-note" }, p.scheduler_reason || p.status_detail || '')))))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "GPU compute processes (nvidia-smi)"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, processes.length)),
            processes.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No process data" }, "Needs the local NVIDIA driver (nvidia-smi) on this machine; DCGM and Prometheus do not report processes.") : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "PID"),
                        (0, jsx_runtime_1.h)("th", null, "Name"),
                        (0, jsx_runtime_1.h)("th", null, "Node"),
                        (0, jsx_runtime_1.h)("th", null, "GPU"),
                        (0, jsx_runtime_1.h)("th", null, "VRAM"))),
                (0, jsx_runtime_1.h)("tbody", null, processes.map((p) => (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.pid),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.name),
                    (0, jsx_runtime_1.h)("td", null, p.node_name),
                    (0, jsx_runtime_1.h)("td", null, p.gpu_index),
                    (0, jsx_runtime_1.h)("td", null, (0, ui_1.mib)(p.used_memory_mib)))))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Kubernetes events"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, events.length)),
            events.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No events" }, "No GPU-relevant Kubernetes events were returned.") : ((0, jsx_runtime_1.h)("table", { className: "data-table" },
                (0, jsx_runtime_1.h)("thead", null,
                    (0, jsx_runtime_1.h)("tr", null,
                        (0, jsx_runtime_1.h)("th", null, "Type"),
                        (0, jsx_runtime_1.h)("th", null, "Reason"),
                        (0, jsx_runtime_1.h)("th", null, "Object"),
                        (0, jsx_runtime_1.h)("th", null, "Message"),
                        (0, jsx_runtime_1.h)("th", null, "Count"),
                        (0, jsx_runtime_1.h)("th", null, "Last seen"))),
                (0, jsx_runtime_1.h)("tbody", null, events.slice(0, 100).map((e) => ((0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)(ui_1.Badge, { kind: e.type === 'Warning' ? 'warning' : 'info' }, e.type)),
                    (0, jsx_runtime_1.h)("td", null, e.reason),
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        e.involved_object_kind,
                        "/",
                        e.involved_object_name),
                    (0, jsx_runtime_1.h)("td", null, e.message),
                    (0, jsx_runtime_1.h)("td", null, e.count),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, (0, ui_1.clock)(e.last_timestamp)))))))))));
}
function renderSources(s, recheck, busy) {
    const now = Date.now();
    const metrics = s.sources_detail?.exported_metrics || {};
    const metricNames = Object.keys(metrics).sort();
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "lv-toolbar" },
            (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", disabled: busy !== '', onClick: recheck }, "Probe every source now"),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "Every probe is read-only: GET/HEAD requests, or a fixed allow-list of nvidia-smi query flags.")),
        (0, jsx_runtime_1.h)("div", { className: "lv-source-grid" }, s.sources.map((src) => ((0, jsx_runtime_1.h)("div", { className: `lv-source ${src.state}`, key: src.id },
            (0, jsx_runtime_1.h)("div", { className: "lv-gpu-head" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("div", { style: { fontWeight: 700 } }, src.name),
                    (0, jsx_runtime_1.h)("div", { className: "lv-note mono", style: { wordBreak: 'break-all' } }, src.endpoint)),
                (0, jsx_runtime_1.h)("div", { className: "lv-badges" },
                    (0, jsx_runtime_1.h)(ui_1.Badge, { kind: (0, views_a_1.stateKind)(src.state) }, ui_1.STATE_LABEL[src.state] || src.state),
                    src.emulated && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "emulated"),
                    src.explicit && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "healthy" }, "configured"))),
            (0, jsx_runtime_1.h)("div", { style: { margin: '8px 0' } }, src.detail),
            src.hint && src.state !== 'connected' && (0, jsx_runtime_1.h)("div", { className: "lv-hint" },
                "\u2192 ",
                src.hint),
            src.last_error && src.state !== 'connected' && (0, jsx_runtime_1.h)("div", { className: "lv-error mono" }, src.last_error),
            (0, jsx_runtime_1.h)("div", { className: "lv-source-stats" },
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("span", null, "Last success"),
                    (0, jsx_runtime_1.h)("b", null, (0, ui_1.ago)(src.last_success_at, now))),
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("span", null, "Latency"),
                    (0, jsx_runtime_1.h)("b", null, src.last_latency_ms === null ? '—' : `${src.last_latency_ms.toFixed(0)} ms`)),
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("span", null, "OK / failed"),
                    (0, jsx_runtime_1.h)("b", null,
                        src.success_count,
                        " / ",
                        src.failure_count)),
                (0, jsx_runtime_1.h)("div", null,
                    (0, jsx_runtime_1.h)("span", null, "Refresh"),
                    (0, jsx_runtime_1.h)("b", null, src.refresh_seconds ? `${src.refresh_seconds}s` : '—'))),
            src.latency_history_ms.length > 1 && (0, jsx_runtime_1.h)(ui_1.Sparkline, { values: src.latency_history_ms, color: "#38bdf8", width: 300, height: 30 }),
            src.facts.length > 0 && ((0, jsx_runtime_1.h)("table", { className: "lv-kv", style: { marginTop: '6px' } },
                (0, jsx_runtime_1.h)("tbody", null, src.facts.map((f) => (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, f.label),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, f.value)))))),
            (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginTop: '6px' } },
                "\uD83D\uDD12 ",
                src.read_only))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Metric coverage"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "which GPU signals the connected sources export")),
            metricNames.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No metric inventory yet" }, "A DCGM exporter or Prometheus must be connected to list metric coverage.") : ((0, jsx_runtime_1.h)("div", { className: "lv-chips" }, metricNames.map((m) => (0, jsx_runtime_1.h)("span", { className: `lv-chip ${metrics[m] ? 'on' : 'off'}` },
                metrics[m] ? '✓' : '✕',
                " ",
                m)))),
            (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginTop: '8px' } }, "A metric that is not exported is reported as \u201Cnot exported\u201D \u2014 never as 0 and never as healthy.")),
        s.notes && s.notes.length > 0 && (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Notes"),
            s.notes.map((n) => (0, jsx_runtime_1.h)("div", { className: "lv-note" },
                "\u2022 ",
                n)))));
}
function draftFromConfig(c) {
    const src = (x) => ({ enabled: x.enabled, endpoint: x.explicit ? x.endpoint : '', token: '', clear: false });
    return {
        cluster_name: c.cluster_name || '',
        interval: String(c.interval_seconds),
        nvidia: c.nvidia_smi_enabled,
        amd: c.amd_smi_enabled !== false,
        host: c.host_vitals_enabled,
        dcgm: src(c.dcgm_exporter), prom: src(c.prometheus), k8s: src(c.kubernetes),
    };
}
function patchFor(d, cur) {
    const p = { enabled: d.enabled, endpoint: d.endpoint.trim() };
    if (d.token.trim())
        p.bearer_token = d.token.trim();
    if (d.clear && cur.token_set)
        p.clear_token = true;
    return p;
}
function buildConfigPatch(d, c) {
    return {
        cluster_name: d.cluster_name.trim(),
        interval_seconds: Number(d.interval),
        nvidia_smi_enabled: d.nvidia,
        amd_smi_enabled: d.amd,
        host_vitals_enabled: d.host,
        dcgm_exporter: patchFor(d.dcgm, c.dcgm_exporter),
        prometheus: patchFor(d.prom, c.prometheus),
        kubernetes: patchFor(d.k8s, c.kubernetes),
    };
}
function srcEditor(title, help, placeholder, d, cur, set, locked) {
    return ((0, jsx_runtime_1.h)("div", { className: "lv-conn" },
        (0, jsx_runtime_1.h)("div", { className: "lv-conn-head" },
            (0, jsx_runtime_1.h)("label", { className: "lv-check-label" },
                (0, jsx_runtime_1.h)("input", { type: "checkbox", checked: d.enabled, disabled: locked, onChange: (e) => set({ ...d, enabled: e.target.checked }) }),
                (0, jsx_runtime_1.h)("b", null, title)),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" }, cur.explicit ? 'endpoint set explicitly' : 'auto-probing the default address')),
        (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginBottom: '6px' } }, help),
        (0, jsx_runtime_1.h)("input", { className: "lv-input wide mono", placeholder: placeholder, value: d.endpoint, disabled: locked || !d.enabled, onInput: (e) => set({ ...d, endpoint: e.target.value }) }),
        (0, jsx_runtime_1.h)("input", { className: "lv-input wide mono", type: "password", autocomplete: "off", disabled: locked || !d.enabled, placeholder: cur.token_set ? 'Bearer token is set — leave blank to keep it' : 'Bearer token (optional)', value: d.token, onInput: (e) => set({ ...d, token: e.target.value }) }),
        cur.token_set && ((0, jsx_runtime_1.h)("label", { className: "lv-check-label lv-note" },
            (0, jsx_runtime_1.h)("input", { type: "checkbox", checked: d.clear, disabled: locked, onChange: (e) => set({ ...d, clear: e.target.checked }) }),
            " remove the stored token")),
        cur.token_file && (0, jsx_runtime_1.h)("div", { className: "lv-note" }, "Token is read from a file configured at startup.")));
}
function renderConnections(s, d, setD, save, reload, busy) {
    const locked = !s.status.config_mutable;
    return ((0, jsx_runtime_1.h)("div", null,
        locked && ((0, jsx_runtime_1.h)("div", { className: "blindspot-box" },
            (0, jsx_runtime_1.h)("strong", null, "Connection settings are read-only here."),
            " ",
            s.status.config_mutable_reason || 'Changing endpoints and tokens is disabled for this session.')),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Telemetry sources"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "Saving restarts the live session and re-checks every source from scratch.")),
            (0, jsx_runtime_1.h)("div", { className: "lv-conn-grid" },
                srcEditor('DCGM exporter', 'Direct scrape of dcgm-exporter /metrics — the lowest-latency GPU source.', 'http://gpu-node:9400/metrics   (blank = probe localhost:9400)', d.dcgm, s.config.dcgm_exporter, (x) => setD({ ...d, dcgm: x }), locked),
                srcEditor('Prometheus', 'Read-only query API. Adds history backfill and cluster-wide coverage.', 'http://prometheus:9090   (blank = probe localhost:9090)', d.prom, s.config.prometheus, (x) => setD({ ...d, prom: x }), locked),
                srcEditor('Kubernetes API', 'Pods, nodes and events (GET/list/watch only). In a cluster the service account is used automatically; otherwise run kubectl proxy.', 'http://127.0.0.1:8001   (blank = probe kubectl proxy)', d.k8s, s.config.kubernetes, (x) => setD({ ...d, k8s: x }), locked))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "This machine & session")),
            (0, jsx_runtime_1.h)("div", { className: "lv-form-grid" },
                (0, jsx_runtime_1.h)("label", { className: "lv-check-label" },
                    (0, jsx_runtime_1.h)("input", { type: "checkbox", checked: d.nvidia, disabled: locked, onChange: (e) => setD({ ...d, nvidia: e.target.checked }) }),
                    " Query the local NVIDIA driver (nvidia-smi)"),
                (0, jsx_runtime_1.h)("label", { className: "lv-check-label" },
                    (0, jsx_runtime_1.h)("input", { type: "checkbox", checked: d.amd, disabled: locked, onChange: (e) => setD({ ...d, amd: e.target.checked }) }),
                    " Query the local AMD driver (amd-smi, experimental)"),
                (0, jsx_runtime_1.h)("label", { className: "lv-check-label" },
                    (0, jsx_runtime_1.h)("input", { type: "checkbox", checked: d.host, disabled: locked, onChange: (e) => setD({ ...d, host: e.target.checked }) }),
                    " Read host vitals (CPU, memory, disk, network)"),
                (0, jsx_runtime_1.h)("label", null,
                    "Cluster / host label",
                    (0, jsx_runtime_1.h)("input", { className: "lv-input wide", value: d.cluster_name, disabled: locked, placeholder: `live@${s.status.hostname}`, onInput: (e) => setD({ ...d, cluster_name: e.target.value }) })),
                (0, jsx_runtime_1.h)("label", null,
                    "Refresh interval (seconds)",
                    (0, jsx_runtime_1.h)("select", { className: "scenario-select", disabled: locked, value: d.interval, onChange: (e) => setD({ ...d, interval: e.target.value }) }, ['1', '2', '5', '10', '15', '30', '60'].map((v) => (0, jsx_runtime_1.h)("option", { value: v, selected: d.interval === v },
                        v,
                        "s"))))),
            (0, jsx_runtime_1.h)("div", { className: "lv-toolbar", style: { marginTop: '12px' } },
                (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", disabled: locked || busy !== '', onClick: save }, busy === 'config' ? 'Saving…' : 'Save & re-check everything'),
                (0, jsx_runtime_1.h)("button", { className: "btn", disabled: busy !== '', onClick: reload }, "Discard changes"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "Tokens are write-only: they are never sent back to the browser."))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Startup-only settings")),
            (0, jsx_runtime_1.h)("table", { className: "lv-kv" },
                (0, jsx_runtime_1.h)("tbody", null, [
                    ['nvidia-smi path', s.config.nvidia_smi_path || '(auto-discovered)'], ['amd-smi path', s.config.amd_smi_path || '(auto-discovered)'],
                    ['History kept', `${s.config.history_points} samples`],
                    ['Idle auto-stop', s.config.idle_timeout_seconds ? (0, ui_1.duration)(s.config.idle_timeout_seconds) : 'never'],
                    ['Prometheus backfill', `${s.config.prometheus_backfill_minutes} min`], ['Running in a cluster', s.config.in_cluster ? 'yes (service account)' : 'no'],
                    ['Remote config changes', s.config.allow_remote_config ? 'allowed' : 'local machine only'],
                ].map(([k, v]) => (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, k),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, v))))),
            (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginTop: '6px' } }, "Binary paths, token files and CA files can only be set with flags or GPULENS_* environment variables, never from the browser."))));
}
// ---------- Thresholds ----------
const TH_LABELS = {
    temp_warning_celsius: ['GPU temperature — warning', '°C'],
    temp_critical_celsius: ['GPU temperature — critical', '°C'],
    mem_temp_warning_celsius: ['HBM temperature — warning', '°C'],
    fb_memory_warning_percent: ['VRAM pressure — warning', '%'],
    power_cap_warning_percent: ['Power cap — warning', '% of limit'],
    low_util_threshold_percent: ['Low utilization below', '%'],
    low_util_window_minutes: ['Low-utilization observation window', 'min'],
    min_utilization_samples: ['Minimum samples for low-utilization', 'samples'],
    high_vram_context_percent: ['High VRAM context', '%'],
    max_staleness_seconds: ['Telemetry considered stale after', 's'],
    pending_grace_seconds: ['Pending-pod grace period', 's'],
    critical_pending_minutes: ['Pending pod becomes critical after', 'min'],
    xid_error_threshold: ['XID error count', 'count'],
    ecc_dbe_threshold: ['ECC double-bit errors', 'count'],
    row_remap_failure_threshold: ['Row-remap failures', 'count'],
    pcie_replay_warning_count: ['PCIe replay count — warning', 'count'],
    nvlink_crc_error_threshold: ['NVLink CRC errors', 'count'],
    correlation_lag_minutes: ['Failure correlation lag', 'min'],
    correlation_lead_minutes: ['Failure correlation lead', 'min'],
    optional_sample_gpu_hourly_rate_usd: ['Sample GPU hourly rate (cost illustration)', 'USD'],
};
function renderThresholds(s, draft, setDraft, apply, reset, busy, canOperate = true) {
    const keys = Object.keys(s.thresholds).sort((a, b) => (TH_LABELS[a]?.[0] || a).localeCompare(TH_LABELS[b]?.[0] || b));
    const changed = keys.filter((k) => draft[k] !== undefined && draft[k] !== '' && Number(draft[k]) !== s.thresholds[k]);
    return ((0, jsx_runtime_1.h)("div", { className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-header" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Rule thresholds for this live session"),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" }, "The simulated demo always uses the defaults; changes here only affect Go Live.")),
        (0, jsx_runtime_1.h)("table", { className: "data-table" },
            (0, jsx_runtime_1.h)("thead", null,
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("th", null, "Threshold"),
                    (0, jsx_runtime_1.h)("th", null, "Default"),
                    (0, jsx_runtime_1.h)("th", null, "Active"),
                    (0, jsx_runtime_1.h)("th", null, "New value"))),
            (0, jsx_runtime_1.h)("tbody", null, keys.map((k) => {
                const over = s.threshold_overrides.indexOf(k) >= 0;
                return ((0, jsx_runtime_1.h)("tr", { key: k },
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("div", null, TH_LABELS[k]?.[0] || k),
                        (0, jsx_runtime_1.h)("div", { className: "lv-note mono" }, k)),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, s.threshold_defaults[k]),
                    (0, jsx_runtime_1.h)("td", { className: "mono" },
                        s.thresholds[k],
                        " ",
                        over && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "warning" }, "overridden")),
                    (0, jsx_runtime_1.h)("td", null,
                        (0, jsx_runtime_1.h)("input", { className: "lv-input mono", style: { width: '110px' }, type: "number", step: "any", placeholder: String(s.thresholds[k]), value: draft[k] ?? '', onInput: (e) => setDraft({ ...draft, [k]: e.target.value }) }),
                        " ",
                        (0, jsx_runtime_1.h)("span", { className: "lv-note" }, TH_LABELS[k]?.[1] || ''))));
            }))),
        (0, jsx_runtime_1.h)("div", { className: "lv-toolbar", style: { marginTop: '12px' } },
            (0, jsx_runtime_1.h)("button", { className: "btn btn-primary", disabled: changed.length === 0 || busy !== '' || !canOperate, onClick: apply },
                "Apply ",
                changed.length || '',
                " change",
                changed.length === 1 ? '' : 's'),
            (0, jsx_runtime_1.h)("button", { className: "btn", disabled: s.threshold_overrides.length === 0 || busy !== '' || !canOperate, onClick: reset }, "Reset all to defaults"),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" }, canOperate
                ? 'Invalid combinations (for example warning above critical) are rejected by the server. Every change is recorded in the audit log.'
                : 'Viewer role: thresholds are read-only for you.'))));
}
// ---------- Activity ----------
function renderActivity(L, s, filter, setFilter) {
    const rows = L.activity.slice().reverse().filter((a) => filter === 'all' || a.severity === filter || a.kind === filter);
    const resolved = s.resolved_incidents || [];
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Activity log"),
                (0, jsx_runtime_1.h)("select", { className: "scenario-select", value: filter, onChange: (e) => setFilter(e.target.value) }, [['all', 'Everything'], ['critical', 'Critical'], ['warning', 'Warnings'], ['success', 'Recoveries'], ['source', 'Source changes'], ['incident', 'Incidents'],
                    ['audit', 'Audit (who changed what)'], ['alert', 'Alerts']].map(([v, l]) => ((0, jsx_runtime_1.h)("option", { value: v, selected: filter === v }, l))))),
            rows.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "Nothing logged yet" }, "Connection changes, incidents opening and resolving, and stale-telemetry events appear here as they happen.") : (rows.slice(0, 300).map((a) => ((0, jsx_runtime_1.h)("div", { className: "lv-row", key: a.seq },
                (0, jsx_runtime_1.h)("span", { className: "mono lv-note", style: { minWidth: '64px' } }, (0, ui_1.clock)(a.t)),
                (0, jsx_runtime_1.h)(ui_1.Badge, { kind: a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'warning' : a.severity === 'success' ? 'healthy' : 'info' }, a.kind),
                (0, jsx_runtime_1.h)("div", { style: { flex: '1' } },
                    (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600 } }, a.title),
                    a.detail && (0, jsx_runtime_1.h)("div", { className: "lv-note" }, a.detail))))))),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Resolved this session"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" }, resolved.length)),
            resolved.length === 0 ? (0, jsx_runtime_1.h)(ui_1.Empty, { title: "No incident has resolved yet" }, "Incidents that stop firing are listed here with how long they lasted.") : (resolved.slice().reverse().map((r) => ((0, jsx_runtime_1.h)("div", { className: "lv-row", key: r.incident.id + r.resolved_at },
                (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "healthy" }, "resolved"),
                (0, jsx_runtime_1.h)("div", { style: { flex: '1' } },
                    (0, jsx_runtime_1.h)("div", { style: { fontWeight: 600 } }, r.incident.title),
                    (0, jsx_runtime_1.h)("div", { className: "lv-note" },
                        r.incident.rule_id,
                        " \u00B7 lasted ",
                        (0, ui_1.duration)(r.duration_seconds),
                        " \u00B7 resolved at ",
                        (0, ui_1.clock)(r.resolved_at))))))))));
}

  };
  __modules["live/views_c"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderFleet = renderFleet;
exports.renderAlerting = renderAlerting;
exports.renderPersistence = renderPersistence;
exports.viewerBanner = viewerBanner;
// Go Live console, part 3: fleet (multi-cluster), alerting and durable-state panels.
const jsx_runtime_1 = require("../jsx-runtime");
const ui_1 = require("./ui");
const views_a_1 = require("./views_a");
function memberLink(m) {
    if (m.kind !== 'peer')
        return '';
    // Credentials are redacted as ***@ by the server; the link is the bare console address.
    return m.url.replace(/\/\/\*\*\*@/, '//') + '/';
}
function renderFleet(L) {
    const f = L.fleet;
    if (!f) {
        return (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)(ui_1.Empty, { title: "Loading the fleet view\u2026" }, "Asking every GPU Lens peer for its summary."));
    }
    const t = f.totals;
    const now = Date.now();
    return ((0, jsx_runtime_1.h)("div", null,
        (0, jsx_runtime_1.h)("div", { className: "lv-stat-grid" },
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Clusters / hosts", value: `${t.reachable}/${t.members}`, sub: "reachable / configured", kind: t.reachable < t.members ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "GPUs", value: t.gpus_total, sub: `${t.gpus_fresh} reporting fresh telemetry` }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Critical incidents", value: t.critical, sub: "across every reachable member", kind: t.critical ? 'critical' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Warnings", value: t.warning, sub: `${t.info} informational`, kind: t.warning ? 'warning' : '' }),
            (0, jsx_runtime_1.h)(ui_1.Stat, { label: "Need attention", value: t.unhealthy, sub: "unreachable, blocked or critical", kind: t.unhealthy ? 'critical' : '' })),
        (0, jsx_runtime_1.h)("div", { className: "panel" },
            (0, jsx_runtime_1.h)("div", { className: "panel-header" },
                (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Fleet \u2014 every GPU Lens instance"),
                (0, jsx_runtime_1.h)("span", { className: "lv-note" },
                    "refreshed every ",
                    f.interval_seconds,
                    "s")),
            (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginBottom: '10px' } }, f.note),
            (0, jsx_runtime_1.h)("div", { className: "lv-fleet-grid" }, f.members.map((m) => {
                const s = m.summary;
                const crit = s ? s.incidents.critical || 0 : 0;
                const warn = s ? s.incidents.warning || 0 : 0;
                const link = memberLink(m);
                return ((0, jsx_runtime_1.h)("div", { className: `lv-fleet-card ${!m.reachable ? 'down' : crit ? 'crit' : warn ? 'warn' : ''}`, key: m.kind + m.name },
                    (0, jsx_runtime_1.h)("div", { className: "lv-fleet-head" },
                        (0, jsx_runtime_1.h)("div", null,
                            (0, jsx_runtime_1.h)("div", { className: "lv-fleet-name" }, s ? s.cluster : m.name),
                            (0, jsx_runtime_1.h)("div", { className: "lv-note mono" }, m.kind === 'local' ? 'this instance' : `${m.name} · ${m.url}`)),
                        (0, jsx_runtime_1.h)("div", { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' } },
                            m.kind === 'local' && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "local"),
                            s && s.emulated && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "emulated"),
                            m.reachable && s ? (0, jsx_runtime_1.h)("span", { className: `badge ${(0, views_a_1.verdictClass)(s.verdict)}` }, s.verdict) : (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "critical" }, "unreachable"))),
                    m.reachable && s ? ((0, jsx_runtime_1.h)(jsx_runtime_1.Fragment, null,
                        (0, jsx_runtime_1.h)("div", { className: "lv-fleet-stats" },
                            (0, jsx_runtime_1.h)("div", null,
                                (0, jsx_runtime_1.h)("b", null,
                                    s.gpus_fresh,
                                    "/",
                                    s.gpus_total),
                                (0, jsx_runtime_1.h)("span", null, "GPUs fresh")),
                            (0, jsx_runtime_1.h)("div", null,
                                (0, jsx_runtime_1.h)("b", { className: crit ? 'crit' : '' }, crit),
                                (0, jsx_runtime_1.h)("span", null, "critical")),
                            (0, jsx_runtime_1.h)("div", null,
                                (0, jsx_runtime_1.h)("b", { className: warn ? 'warn' : '' }, warn),
                                (0, jsx_runtime_1.h)("span", null, "warning")),
                            (0, jsx_runtime_1.h)("div", null,
                                (0, jsx_runtime_1.h)("b", null,
                                    s.sources_connected,
                                    "/",
                                    s.sources_enabled),
                                (0, jsx_runtime_1.h)("span", null, "sources"))),
                        s.top_incidents.length > 0
                            ? (0, jsx_runtime_1.h)("ul", { className: "lv-fleet-incidents" }, s.top_incidents.map((x) => (0, jsx_runtime_1.h)("li", null, x)))
                            : (0, jsx_runtime_1.h)("div", { className: "lv-note" }, s.gpus_total ? 'No open incidents.' : 'No GPU telemetry on this member — not the same as healthy.'),
                        (0, jsx_runtime_1.h)("div", { className: "lv-note mono", style: { marginTop: '6px' } },
                            s.runtime,
                            " v",
                            s.version,
                            " \u00B7 ",
                            s.state,
                            " \u00B7 last cycle ",
                            s.last_cycle_at ? (0, ui_1.ago)(s.last_cycle_at, now) : 'never',
                            m.kind === 'peer' ? ` · ${(0, ui_1.num)(m.latency_ms, 0)} ms` : ''))) : ((0, jsx_runtime_1.h)("div", { className: "blindspot-box", style: { marginTop: '8px' } },
                        (0, jsx_runtime_1.h)("strong", null, "No summary from this member."),
                        " ",
                        m.error || 'Not polled yet.',
                        m.last_ok_at && (0, jsx_runtime_1.h)("span", null,
                            " Last answered ",
                            (0, ui_1.ago)(m.last_ok_at, now),
                            "."))),
                    link && (0, jsx_runtime_1.h)("a", { className: "btn", style: { marginTop: '8px', display: 'inline-block', textDecoration: 'none' }, href: link, target: "_blank", rel: "noopener noreferrer" }, "Open its console \u2197")));
            })))));
}
function renderAlerting(s, canOperate, busy, sendTest) {
    const a = s.alerts;
    if (!a)
        return null;
    return ((0, jsx_runtime_1.h)("div", { className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-header" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Alerting"),
            a.enabled ? (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "healthy" },
                "on \u00B7 ",
                a.min_severity,
                "+") : (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "off")),
        (0, jsx_runtime_1.h)("div", { className: "lv-note", style: { marginBottom: '8px' } }, a.note),
        a.enabled && ((0, jsx_runtime_1.h)("table", { className: "data-table" },
            (0, jsx_runtime_1.h)("thead", null,
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("th", null, "Destination"),
                    (0, jsx_runtime_1.h)("th", null, "Sent"),
                    (0, jsx_runtime_1.h)("th", null, "Failed"),
                    (0, jsx_runtime_1.h)("th", null, "Last delivery"),
                    (0, jsx_runtime_1.h)("th", null, "Last error"))),
            (0, jsx_runtime_1.h)("tbody", null, a.destinations.map((d) => ((0, jsx_runtime_1.h)("tr", { key: d.kind },
                (0, jsx_runtime_1.h)("td", null,
                    (0, jsx_runtime_1.h)("b", null, d.kind === 'slack' ? 'Slack' : 'Webhook'),
                    " ",
                    (0, jsx_runtime_1.h)("span", { className: "lv-note mono" }, d.target),
                    " ",
                    d.signed && (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "signed")),
                (0, jsx_runtime_1.h)("td", { className: "mono" }, d.sent),
                (0, jsx_runtime_1.h)("td", { className: "mono" },
                    d.failed,
                    d.dropped ? ` (+${d.dropped} dropped)` : ''),
                (0, jsx_runtime_1.h)("td", { className: "mono" }, d.last_success_at ? `${(0, ui_1.ago)(d.last_success_at, Date.now())} (${d.last_event})` : 'never'),
                (0, jsx_runtime_1.h)("td", { className: "lv-note" }, d.last_error || '—'))))))),
        (0, jsx_runtime_1.h)("div", { className: "lv-toolbar", style: { marginTop: '10px' } },
            (0, jsx_runtime_1.h)("button", { className: "btn", disabled: !a.enabled || !canOperate || busy !== '', onClick: sendTest }, busy === 'alerts' ? 'Sending…' : 'Send a test alert'),
            (0, jsx_runtime_1.h)("span", { className: "lv-note" }, a.enabled
                ? `Tracking ${a.tracked_incidents} open incident(s). Alert destinations can only be changed at startup, never from the browser.`
                : 'Flags: -alert-slack-webhook, -alert-webhook-url, -alert-webhook-secret-file, -alert-min-severity, -public-url (see docs/ALERTING.md).'))));
}
function renderPersistence(s) {
    const p = s.persistence;
    if (!p)
        return null;
    const now = Date.now();
    return ((0, jsx_runtime_1.h)("div", { className: "panel" },
        (0, jsx_runtime_1.h)("div", { className: "panel-header" },
            (0, jsx_runtime_1.h)("div", { className: "panel-title" }, "Durable live state"),
            p.enabled ? (p.last_error ? (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "warning" }, "save failing") : (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "healthy" }, "on")) : (0, jsx_runtime_1.h)(ui_1.Badge, { kind: "info" }, "memory only")),
        (0, jsx_runtime_1.h)("div", { className: "lv-note" }, p.note),
        p.enabled && ((0, jsx_runtime_1.h)("table", { className: "lv-kv", style: { marginTop: '8px' } },
            (0, jsx_runtime_1.h)("tbody", null,
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, "File"),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.path)),
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, "Restored at startup"),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.loaded_at ? (0, ui_1.ago)(p.loaded_at, now) : 'no earlier state')),
                (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, "Last saved"),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.saved_at ? (0, ui_1.ago)(p.saved_at, now) : 'not yet')),
                p.last_error && (0, jsx_runtime_1.h)("tr", null,
                    (0, jsx_runtime_1.h)("td", null, "Last error"),
                    (0, jsx_runtime_1.h)("td", { className: "mono" }, p.last_error)))))));
}
function viewerBanner(s) {
    if (s.status.can_operate !== false)
        return null;
    return ((0, jsx_runtime_1.h)("div", { className: "lv-alert info" },
        (0, jsx_runtime_1.h)("span", null,
            (0, jsx_runtime_1.h)("b", null, "Read-only access."),
            " You are signed in as ",
            (0, jsx_runtime_1.h)("span", { className: "mono" }, s.status.user || 'viewer'),
            " with the viewer role: you can watch everything, but pausing collection, re-checking, thresholds, connections and test alerts need an admin.")));
}

  };
  __modules["main"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("./jsx-runtime");
const App_1 = require("./App");
const LiveConsole_1 = require("./live/LiveConsole");
const mode_1 = require("./mode");
const theme_1 = require("./theme");
const rootEl = document.getElementById('root');
if (rootEl) {
    (0, theme_1.initTheme)();
    (0, mode_1.initMode)();
    (0, jsx_runtime_1.mountApp)(() => ((0, mode_1.isLive)() ? (0, jsx_runtime_1.h)(LiveConsole_1.LiveConsole, { onExit: () => (0, mode_1.setLive)(false) }) : (0, jsx_runtime_1.h)(App_1.App, null)), rootEl);
}

  };
  __modules["mode"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isLive = isLive;
exports.setLive = setLive;
exports.initMode = initMode;
// Switches between Go Live (the default view) and the simulated demo (?view=demo). Both draw the same app shell
// (shell.tsx); the switch itself is a button in that shell's top bar.
const jsx_runtime_1 = require("./jsx-runtime");
let liveMode = true;
function isLive() {
    return liveMode;
}
function syncUrl() {
    try {
        const u = new URL(window.location.href);
        if (liveMode)
            u.searchParams.delete('view');
        else {
            u.searchParams.set('view', 'demo');
            u.searchParams.delete('live_tab');
        }
        window.history.replaceState(null, '', u.toString());
    }
    catch {
        /* ignore */
    }
}
function setLive(on) {
    if (liveMode === on)
        return;
    liveMode = on;
    syncUrl();
    window.scrollTo(0, 0);
    (0, jsx_runtime_1.requestRender)();
}
function initMode() {
    try {
        // Go Live opens first; ?view=demo opens the simulation. (Old ?view=live links keep working.)
        liveMode = new URLSearchParams(window.location.search).get('view') !== 'demo';
    }
    catch {
        liveMode = true;
    }
}

  };
  __modules["shell"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BrandMark = BrandMark;
exports.SeverityChip = SeverityChip;
exports.Shell = Shell;
exports.PageHead = PageHead;
exports.SubNav = SubNav;
// The app shell shared by the live console and the simulation: a slim top bar and a grouped sidebar.
//
// Both modes used to draw their own masthead, tab strip and floating buttons. One shell keeps them looking
// like one product, puts every global action in one place (the top bar and its "more" menu), and leaves the
// page body to the view. Nothing in here fetches data; callers pass what to show.
const jsx_runtime_1 = require("./jsx-runtime");
/** The product mark. favicon.svg is the GPU Lens logo tile, served from web/public. */
function BrandMark() {
    return ((0, jsx_runtime_1.h)("div", { className: "app-brand" },
        (0, jsx_runtime_1.h)("img", { src: "/favicon.svg", width: "28", height: "28", alt: "" }),
        (0, jsx_runtime_1.h)("span", null, "GPU Lens")));
}
/** One button for "how bad is it right now", on every page. Hidden when nothing is open. */
function SeverityChip(props) {
    const c = props.critical || 0;
    const w = props.warning || 0;
    const i = props.inconclusive || 0;
    if (c + w + i === 0)
        return (0, jsx_runtime_1.h)("span", { className: "sev-chip sev-ok" }, "No open incidents");
    const kind = c > 0 ? 'is-critical' : w > 0 ? 'is-warning' : 'is-info';
    const parts = [];
    if (c > 0)
        parts.push((0, jsx_runtime_1.h)("b", { key: "c" },
            c,
            " critical"));
    if (w > 0)
        parts.push((0, jsx_runtime_1.h)("span", { key: "w" },
            parts.length ? '· ' : '',
            w,
            " warning"));
    if (i > 0)
        parts.push((0, jsx_runtime_1.h)("span", { key: "i" },
            parts.length ? '· ' : '',
            i,
            " inconclusive"));
    return ((0, jsx_runtime_1.h)("button", { className: 'sev-chip ' + kind, onClick: props.onClick, title: "Open the incident queue" }, parts));
}
const DOTS = ((0, jsx_runtime_1.h)("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true" },
    (0, jsx_runtime_1.h)("circle", { cx: "5", cy: "12", r: "2" }),
    (0, jsx_runtime_1.h)("circle", { cx: "12", cy: "12", r: "2" }),
    (0, jsx_runtime_1.h)("circle", { cx: "19", cy: "12", r: "2" })));
function MoreMenu(props) {
    const [open, setOpen] = (0, jsx_runtime_1.useState)(false);
    (0, jsx_runtime_1.useEffect)(() => {
        if (!open)
            return undefined;
        const close = (e) => {
            const t = e.target;
            if (t && t.closest && t.closest('.app-menu'))
                return;
            setOpen(false);
        };
        const esc = (e) => {
            if (e.key === 'Escape')
                setOpen(false);
        };
        document.addEventListener('click', close);
        document.addEventListener('keydown', esc);
        return () => {
            document.removeEventListener('click', close);
            document.removeEventListener('keydown', esc);
        };
    }, [open]);
    return ((0, jsx_runtime_1.h)("div", { className: "app-menu" },
        (0, jsx_runtime_1.h)("button", { className: "icon-btn", "aria-label": "More actions", "aria-haspopup": "menu", "aria-expanded": open ? 'true' : 'false', onClick: () => setOpen(!open) }, DOTS),
        open ? ((0, jsx_runtime_1.h)("div", { className: "app-menu-list", role: "menu" }, props.items.map((m) => ((0, jsx_runtime_1.h)("button", { key: m.label, role: "menuitem", disabled: !!m.disabled, title: m.title || '', onClick: () => {
                setOpen(false);
                m.onClick();
            } }, m.label))))) : null));
}
function Shell(props) {
    return ((0, jsx_runtime_1.h)("div", { className: "app-shell" },
        (0, jsx_runtime_1.h)("header", { className: "app-top" },
            (0, jsx_runtime_1.h)(BrandMark, null),
            (0, jsx_runtime_1.h)("span", { className: "app-divider", "aria-hidden": "true" }),
            (0, jsx_runtime_1.h)("div", { className: "app-context" }, props.context),
            (0, jsx_runtime_1.h)("div", { className: "app-status" }, props.status),
            (0, jsx_runtime_1.h)("div", { className: "app-spacer" }),
            (0, jsx_runtime_1.h)("div", { className: "app-actions" },
                props.actions,
                (0, jsx_runtime_1.h)(MoreMenu, { items: props.menu }))),
        (0, jsx_runtime_1.h)("div", { className: "app-body" },
            (0, jsx_runtime_1.h)("nav", { className: "app-nav", "aria-label": "Main" },
                (0, jsx_runtime_1.h)("div", { className: "app-nav-inner" },
                    props.nav.map((g) => ((0, jsx_runtime_1.h)("div", { className: "nav-group", key: g.label },
                        (0, jsx_runtime_1.h)("div", { className: "nav-group-label" }, g.label),
                        g.items.map((it) => {
                            const on = props.active === it.key || (it.also || []).indexOf(props.active) >= 0;
                            return ((0, jsx_runtime_1.h)("button", { key: it.key, className: 'nav-item' + (on ? ' active' : ''), "aria-current": on ? 'page' : undefined, onClick: () => props.onNav(it.key) },
                                (0, jsx_runtime_1.h)("span", null, it.label),
                                it.count !== null && it.count !== undefined && it.count !== '' ? ((0, jsx_runtime_1.h)("span", { className: 'nav-count' + (it.tone ? ' ' + it.tone : '') }, it.count)) : null));
                        })))),
                    props.navFooter ? (0, jsx_runtime_1.h)("div", { className: "nav-footer" }, props.navFooter) : null)),
            (0, jsx_runtime_1.h)("main", { className: "app-main" },
                props.notices ? (0, jsx_runtime_1.h)("div", { className: "app-notices" }, props.notices) : null,
                props.children,
                props.footer ? (0, jsx_runtime_1.h)("div", { className: "app-footer" }, props.footer) : null))));
}
/** Page heading: title, one line of context, and an optional control on the right. */
function PageHead(props) {
    return ((0, jsx_runtime_1.h)("div", { className: "page-head" },
        (0, jsx_runtime_1.h)("div", null,
            (0, jsx_runtime_1.h)("h1", { className: "page-title" }, props.title),
            props.sub ? (0, jsx_runtime_1.h)("p", { className: "page-sub" }, props.sub) : null),
        props.right ? (0, jsx_runtime_1.h)("div", { className: "page-head-right" }, props.right) : null));
}
/** Tabs inside one page (Sources: status, checks, host, connections). */
function SubNav(props) {
    return ((0, jsx_runtime_1.h)("div", { className: "subnav", role: "tablist" }, props.items.map(([k, label]) => ((0, jsx_runtime_1.h)("button", { key: k, role: "tab", "aria-selected": props.active === k ? 'true' : 'false', className: 'subnav-item' + (props.active === k ? ' active' : ''), onClick: () => props.onChange(k) }, label)))));
}

  };
  __modules["theme"] = function(module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyTheme = applyTheme;
exports.currentTheme = currentTheme;
exports.initTheme = initTheme;
exports.chooseTheme = chooseTheme;
exports.themeMenuItem = themeMenuItem;
// Paper (light, default) and ink (dark) themes. The choice is remembered per browser.
// The theme is pure CSS on <html data-theme="...">, so no component DOM changes between themes.
// The switch lives in the top bar's "more" menu (see shell.tsx); nothing floats over the page.
const jsx_runtime_1 = require("./jsx-runtime");
// A new key, so every visitor first sees the paper (day) theme once; after that their own choice sticks.
const KEY = 'gpulens-theme-v3';
function read() {
    try {
        const v = window.localStorage.getItem(KEY);
        if (v === 'dark' || v === 'light')
            return v;
    }
    catch {
        /* storage can be unavailable; fall through */
    }
    return 'light';
}
function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
}
function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}
function initTheme() {
    applyTheme(read());
}
function chooseTheme(t) {
    try {
        window.localStorage.setItem(KEY, t);
    }
    catch {
        /* ignore */
    }
    applyTheme(t);
    (0, jsx_runtime_1.requestRender)();
}
/** The menu entry that switches to the other theme. */
function themeMenuItem() {
    const next = currentTheme() === 'light' ? 'dark' : 'light';
    return {
        label: next === 'dark' ? 'Switch to dark theme' : 'Switch to light theme',
        onClick: () => chooseTheme(next),
    };
}

  };
  __modules["types"] = function(module, exports, require) {
"use strict";
// Strict TypeScript interfaces matching the Go backend REST API responses (`internal/domain/models.go`).
Object.defineProperty(exports, "__esModule", { value: true });

  };
  const rt = __require("jsx-runtime");
  window.h = rt.h;
  window.Fragment = rt.Fragment;
  __require("main");
})();
