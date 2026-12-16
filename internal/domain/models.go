// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package domain

import (
	"strings"
	"time"
)

// Severity represents explainable incident severity levels.
type Severity string

const (
	SeverityInfo     Severity = "info"
	SeverityWarning  Severity = "warning"
	SeverityCritical Severity = "critical"
)

// EvalStatus represents the deterministic outcome of evaluating a diagnostic rule.
type EvalStatus string

const (
	EvalStatusTriggered    EvalStatus = "triggered"
	EvalStatusInconclusive EvalStatus = "inconclusive"
	EvalStatusSuppressed   EvalStatus = "suppressed"
	EvalStatusHealthy      EvalStatus = "healthy"
)

// EvidenceStrength explicitly describes how strongly the available signals support a finding.
// Unlike arbitrary percentage confidence scores, EvidenceStrength follows a strict rubric:
// - Strong: Multi-layer corroboration (e.g., pod failure + GPU hardware error metric + node/kubelet event) with fresh data.
// - Moderate: Single-layer authoritative signal (e.g., FailedScheduling with node inventory, or node-level hardware fault) with fresh data.
// - Contextual: Threshold crossed with complete, fresh data, but workload intent (I/O, CPU stall, VRAM residency) requires operator verification.
// - Inconclusive: Missing, stale, or unmapped telemetry prevents complete verification.
type EvidenceStrength string

const (
	EvidenceStrong       EvidenceStrength = "strong"
	EvidenceModerate     EvidenceStrength = "moderate"
	EvidenceContextual   EvidenceStrength = "contextual"
	EvidenceInconclusive EvidenceStrength = "inconclusive"
)

// MappingStatus tracks whether a GPU device's telemetry carries Kubernetes workload attribution labels.
type MappingStatus string

const (
	MappingMapped           MappingStatus = "mapped"
	MappingUnallocated      MappingStatus = "unallocated"
	MappingMissingPodLabels MappingStatus = "missing_pod_labels"
)

// ClusterSnapshot is the normalized point-in-time representation of cluster state and GPU telemetry.
// The rules engine and capacity calculator consume only ClusterSnapshot, decoupling them from data sources.
type ClusterSnapshot struct {
	ScenarioID          string            `json:"scenario_id"`
	ScenarioName        string            `json:"scenario_name"`
	ScenarioDescription string            `json:"scenario_description"`
	ClusterName         string            `json:"cluster_name"`
	DataMode            string            `json:"data_mode"` // "simulated_fixture" or "live_telemetry"
	CollectedAt         time.Time         `json:"collected_at"`
	Sources             []SourceHealth    `json:"sources"`
	Nodes               []NodeState       `json:"nodes"`
	GPUs                []GPUDevice       `json:"gpus"`
	Pods                []WorkloadPod     `json:"pods"`
	Events              []K8sEvent        `json:"events"`
	ExportedMetrics     map[string]bool   `json:"exported_metrics"`
	MetricMappings      map[string]string `json:"metric_mappings"`
	// TimelineEvents lets a fixture scenario carry a crash-timeline event stream, so the Crash Timeline
	// view works in the offline simulation exactly as it does against a live cluster.
	TimelineEvents []TimelineEvent `json:"timeline_events,omitempty"`
}

// SourceHealth represents the collection status and freshness of an infrastructure data source.
type SourceHealth struct {
	ID                    string    `json:"id"`
	Name                  string    `json:"name"`
	Kind                  string    `json:"kind"` // "fixture", "kubernetes", "prometheus", "dcgm_exporter"
	Mode                  string    `json:"mode"` // "simulated" or "live"
	Endpoint              string    `json:"endpoint"`
	Available             bool      `json:"available"`
	ReadOnlyVerified      bool      `json:"read_only_verified"`
	LastSuccessAt         time.Time `json:"last_success_at"`
	LastError             string    `json:"last_error,omitempty"`
	StalenessSeconds      float64   `json:"staleness_seconds"`
	IsStale               bool      `json:"is_stale"`
	ExportedRequiredCount int       `json:"exported_required_count"`
	ExportedOptionalCount int       `json:"exported_optional_count"`
	MissingOptional       []string  `json:"missing_optional,omitempty"`
	MissingRequired       []string  `json:"missing_required,omitempty"`
	Notes                 string    `json:"notes,omitempty"`
}

// NodeCondition represents a Kubernetes Node status condition (including Node Problem Detector GPU conditions).
type NodeCondition struct {
	Type               string    `json:"type"`
	Status             string    `json:"status"` // "True", "False", "Unknown"
	Reason             string    `json:"reason"`
	Message            string    `json:"message"`
	LastTransitionTime time.Time `json:"last_transition_time"`
}

// NodeState represents normalized Kubernetes node state and GPU capacity vs. allocatable inventory.
type NodeState struct {
	Name           string            `json:"name"`
	Ready          bool              `json:"ready"`
	Schedulable    bool              `json:"schedulable"`
	GPUModel       string            `json:"gpu_model"`
	GPUCapacity    int               `json:"gpu_capacity"`
	GPUAllocatable int               `json:"gpu_allocatable"`
	GPUAllocated   int               `json:"gpu_allocated"`
	Labels         map[string]string `json:"labels,omitempty"`
	Taints         []string          `json:"taints,omitempty"`
	Conditions     []NodeCondition   `json:"conditions,omitempty"`
}

// GPUMetricPoint is a single time-series observation for a GPU device.
type GPUMetricPoint struct {
	Timestamp                 time.Time `json:"timestamp"`
	GPUUtilPercent            float64   `json:"gpu_util_percent"`                 // DCGM_FI_DEV_GPU_UTIL (%)
	MemCopyUtilPercent        float64   `json:"mem_copy_util_percent"`            // DCGM_FI_DEV_MEM_COPY_UTIL (%)
	FBUsedMiB                 float64   `json:"fb_used_mib"`                      // DCGM_FI_DEV_FB_USED (MiB)
	FBFreeMiB                 float64   `json:"fb_free_mib"`                      // DCGM_FI_DEV_FB_FREE (MiB)
	GPUTempCelsius            float64   `json:"gpu_temp_celsius"`                 // DCGM_FI_DEV_GPU_TEMP (C)
	MemoryTempCelsius         float64   `json:"memory_temp_celsius"`              // DCGM_FI_DEV_MEMORY_TEMP (C)
	PowerUsageWatts           float64   `json:"power_usage_watts"`                // DCGM_FI_DEV_POWER_USAGE (W)
	XIDErrorCode              int       `json:"xid_error_code"`                   // DCGM_FI_DEV_XID_ERRORS (last XID code)
	PCIeReplayCounter         int       `json:"pcie_replay_counter"`              // DCGM_FI_DEV_PCIE_REPLAY_COUNTER
	RowRemapFailure           int       `json:"row_remap_failure"`                // DCGM_FI_DEV_ROW_REMAP_FAILURE (0 or 1)
	UncorrectableRemappedRows int       `json:"uncorrectable_remapped_rows"`      // DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS
	ECCDBEVolTotal            *int      `json:"ecc_dbe_vol_total,omitempty"`      // Optional: DCGM_FI_DEV_ECC_DBE_VOL_TOTAL
	ECCSBEVolTotal            *int      `json:"ecc_sbe_vol_total,omitempty"`      // Optional: DCGM_FI_DEV_ECC_SBE_VOL_TOTAL
	NVLinkCRCFlitErrors       *int      `json:"nvlink_crc_flit_errors,omitempty"` // Optional: DCGM_FI_DEV_NVLINK_CRC_FLIT_ERROR_COUNT_TOTAL
	NVLinkReplayErrors        *int      `json:"nvlink_replay_errors,omitempty"`   // Optional: DCGM_FI_DEV_NVLINK_REPLAY_ERROR_COUNT_TOTAL
	ThermalViolationNs        *int64    `json:"thermal_violation_ns,omitempty"`   // Optional: DCGM_FI_DEV_THERMAL_VIOLATION
	PowerViolationNs          *int64    `json:"power_violation_ns,omitempty"`     // Optional: DCGM_FI_DEV_POWER_VIOLATION
	HealthStatus              *int      `json:"health_status,omitempty"`          // Optional: DCGM_EXP_GPU_HEALTH_STATUS (0=PASS, 10=WARN, 20=FAIL)
	ClockThrottleReason       string    `json:"clock_throttle_reason,omitempty"`  // Optional: DCGM_EXP_CLOCK_EVENTS_COUNT clock_event label
}

// GPUDevice represents a physical GPU or MIG instance reported by telemetry.
type GPUDevice struct {
	UUID               string           `json:"uuid"`
	DeviceIndex        int              `json:"device_index"`
	NodeName           string           `json:"node_name"`
	ModelName          string           `json:"model_name"`
	PCIBusID           string           `json:"pci_bus_id"`
	DriverVersion      string           `json:"driver_version"`
	PowerLimitWatts    float64          `json:"power_limit_watts"`
	TotalMemoryMiB     float64          `json:"total_memory_mib"`
	AllocatedNamespace string           `json:"allocated_namespace,omitempty"`
	AllocatedPod       string           `json:"allocated_pod,omitempty"`
	AllocatedContainer string           `json:"allocated_container,omitempty"`
	MappingStatus      MappingStatus    `json:"mapping_status"`
	LastSampleAt       time.Time        `json:"last_sample_at"`
	StalenessSeconds   float64          `json:"staleness_seconds"`
	IsStale            bool             `json:"is_stale"`
	Latest             GPUMetricPoint   `json:"latest"`
	Samples            []GPUMetricPoint `json:"samples"`
}

// ContainerTermination captures the last termination state of a workload container.
type ContainerTermination struct {
	ExitCode   int       `json:"exit_code"`
	Reason     string    `json:"reason"`
	Message    string    `json:"message"`
	StartedAt  time.Time `json:"started_at"`
	FinishedAt time.Time `json:"finished_at"`
}

// WorkloadPod represents a normalized Kubernetes Pod requesting or using GPUs.
// Sensitive fields (env vars, command args, secrets) are stripped during normalization.
type WorkloadPod struct {
	Name             string                `json:"name"`
	Namespace        string                `json:"namespace"`
	UID              string                `json:"uid"`
	OwnerKind        string                `json:"owner_kind"`
	OwnerName        string                `json:"owner_name"`
	Phase            string                `json:"phase"` // "Pending", "Running", "Failed", "Succeeded"
	NodeName         string                `json:"node_name,omitempty"`
	RequestedGPUs    int                   `json:"requested_gpus"`
	AssignedGPUUUIDs []string              `json:"assigned_gpu_uuids,omitempty"`
	CreatedAt        time.Time             `json:"created_at"`
	StartedAt        *time.Time            `json:"started_at,omitempty"`
	RestartCount     int                   `json:"restart_count"`
	LastTermination  *ContainerTermination `json:"last_termination,omitempty"`
	NodeSelector     map[string]string     `json:"node_selector,omitempty"`
	Tolerations      []string              `json:"tolerations,omitempty"`
	SchedulerReason  string                `json:"scheduler_reason,omitempty"`
	SchedulerMessage string                `json:"scheduler_message,omitempty"`
	// StatusDetail is a short kubectl-style status hint (for example "ContainerCreating", "CrashLoopBackOff")
	// or, for workloads inferred from telemetry, a note about where the attribution came from.
	StatusDetail string `json:"status_detail,omitempty"`
}

// K8sEvent represents a normalized Kubernetes Event associated with a Pod or Node.
type K8sEvent struct {
	ID                      string    `json:"id"`
	Type                    string    `json:"type"` // "Normal", "Warning"
	Reason                  string    `json:"reason"`
	Message                 string    `json:"message"`
	SourceComponent         string    `json:"source_component"`
	InvolvedObjectKind      string    `json:"involved_object_kind"` // "Pod", "Node"
	InvolvedObjectNamespace string    `json:"involved_object_namespace,omitempty"`
	InvolvedObjectName      string    `json:"involved_object_name"`
	NodeName                string    `json:"node_name,omitempty"`
	Count                   int       `json:"count"`
	FirstTimestamp          time.Time `json:"first_timestamp"`
	LastTimestamp           time.Time `json:"last_timestamp"`
}

// EvidenceItem represents a single verifiable piece of supporting or contradicting evidence.
type EvidenceItem struct {
	Kind       string    `json:"kind"`     // "metric", "k8s_event", "pod_state", "node_state", "source_state"
	Polarity   string    `json:"polarity"` // "supporting", "contradicting", "contextual"
	Source     string    `json:"source"`   // e.g. "dcgm_exporter", "kube-scheduler", "kubelet"
	MetricName string    `json:"metric_name,omitempty"`
	ObjectRef  string    `json:"object_ref"`
	Summary    string    `json:"summary"`
	Value      string    `json:"value"`
	Threshold  string    `json:"threshold,omitempty"`
	ObservedAt time.Time `json:"observed_at"`
}

// TimelineEntry orders correlated events, metric transitions, and pod state changes chronologically.
type TimelineEntry struct {
	Timestamp time.Time `json:"timestamp"`
	Layer     string    `json:"layer"`    // "gpu_telemetry", "k8s_node", "k8s_scheduler", "k8s_pod"
	Severity  string    `json:"severity"` // "info", "warning", "critical"
	ObjectRef string    `json:"object_ref"`
	EventType string    `json:"event_type"`
	Summary   string    `json:"summary"`
}

// Incident is a deterministic, evidence-backed diagnostic finding produced by a rule.
type Incident struct {
	ID                    string           `json:"id"`
	Fingerprint           string           `json:"fingerprint"`
	RuleID                string           `json:"rule_id"`
	RuleName              string           `json:"rule_name"`
	Category              string           `json:"category"` // "scheduling", "hardware_health", "utilization", "failure_correlation", "data_freshness", "thermal_power_memory"
	Severity              Severity         `json:"severity"`
	EvalStatus            EvalStatus       `json:"eval_status"`
	EvidenceStrength      EvidenceStrength `json:"evidence_strength"`
	EvidenceStrengthBasis string           `json:"evidence_strength_basis"`
	Title                 string           `json:"title"`
	Summary               string           `json:"summary"`
	ObservedFacts         []string         `json:"observed_facts"`
	PossibleCauses        []string         `json:"possible_causes"`
	SupportingEvidence    []EvidenceItem   `json:"supporting_evidence"`
	ContradictingEvidence []EvidenceItem   `json:"contradicting_evidence"`
	Timeline              []TimelineEntry  `json:"timeline"`
	AffectedResources     []string         `json:"affected_resources"`
	SuggestedChecks       []string         `json:"suggested_checks"`
	InconclusiveReason    string           `json:"inconclusive_reason,omitempty"`
	DataMode              string           `json:"data_mode"`
	ScenarioID            string           `json:"scenario_id"`
	FirstSeenAt           time.Time        `json:"first_seen_at"`
	LastSeenAt            time.Time        `json:"last_seen_at"`
	OccurrenceCount       int              `json:"occurrence_count"`
}

// RuleThresholdView describes a configurable parameter exposed by a rule.
type RuleThresholdView struct {
	Key         string  `json:"key"`
	Label       string  `json:"label"`
	Value       float64 `json:"value"`
	Unit        string  `json:"unit"`
	Description string  `json:"description"`
}

// RuleDefinition documents a rule in the rule registry for operator inspection.
type RuleDefinition struct {
	ID                     string              `json:"id"`
	Name                   string              `json:"name"`
	Category               string              `json:"category"`
	DefaultSeverity        Severity            `json:"default_severity"`
	Description            string              `json:"description"`
	RequiredSignals        []string            `json:"required_signals"`
	OptionalSignals        []string            `json:"optional_signals"`
	Thresholds             []RuleThresholdView `json:"thresholds"`
	SuppressionConditions  []string            `json:"suppression_conditions"`
	InconclusiveConditions []string            `json:"inconclusive_conditions"`
	SuggestedChecks        []string            `json:"suggested_checks"`
}

// NodeCapacityBreakdown summarizes GPU capacity and utilization per node.
type NodeCapacityBreakdown struct {
	NodeName        string   `json:"node_name"`
	GPUModel        string   `json:"gpu_model"`
	Schedulable     bool     `json:"schedulable"`
	Ready           bool     `json:"ready"`
	CapacityGPUs    int      `json:"capacity_gpus"`
	AllocatableGPUs int      `json:"allocatable_gpus"`
	UnavailableGPUs int      `json:"unavailable_gpus"`
	AllocatedGPUs   int      `json:"allocated_gpus"`
	FreeAllocatable int      `json:"free_allocatable_gpus"`
	MeanGPUUtil     *float64 `json:"mean_gpu_util_percent,omitempty"`
	MeanFBUsedPct   *float64 `json:"mean_fb_used_percent,omitempty"`
	FreshGPUs       int      `json:"fresh_gpus"`
	StaleGPUs       int      `json:"stale_gpus"`
	UnmappedPodGPUs int      `json:"unmapped_pod_gpus"`
	StatusNote      string   `json:"status_note"`
}

// PendingWorkloadSummary summarizes a pending GPU pod and its observable scheduling reason.
type PendingWorkloadSummary struct {
	Namespace        string    `json:"namespace"`
	PodName          string    `json:"pod_name"`
	OwnerRef         string    `json:"owner_ref"`
	RequestedGPUs    int       `json:"requested_gpus"`
	PendingMinutes   float64   `json:"pending_minutes"`
	ObservedReason   string    `json:"observed_reason"`
	SchedulerMessage string    `json:"scheduler_message"`
	EvidenceComplete bool      `json:"evidence_complete"`
	CreatedAt        time.Time `json:"created_at"`
}

// LowUtilPodWindow documents a running workload whose allocated GPUs show persistently low compute utilization.
type LowUtilPodWindow struct {
	Namespace              string    `json:"namespace"`
	PodName                string    `json:"pod_name"`
	OwnerRef               string    `json:"owner_ref"`
	NodeName               string    `json:"node_name"`
	AllocatedGPUs          int       `json:"allocated_gpus"`
	AssignedGPUUUIDs       []string  `json:"assigned_gpu_uuids"`
	ObservationWindowMins  float64   `json:"observation_window_minutes"`
	SampleCount            int       `json:"sample_count"`
	MeanGPUUtilPercent     float64   `json:"mean_gpu_util_percent"`
	MinGPUUtilPercent      float64   `json:"min_gpu_util_percent"`
	MaxGPUUtilPercent      float64   `json:"max_gpu_util_percent"`
	MeanMemCopyUtilPercent float64   `json:"mean_mem_copy_util_percent"`
	MeanFBUsedMiB          float64   `json:"mean_fb_used_mib"`
	MeanFBUsedPercent      float64   `json:"mean_fb_used_percent"`
	TotalAllocatedGPUHours float64   `json:"total_allocated_gpu_hours"`
	LowUtilGPUHours        float64   `json:"low_util_gpu_hours"`
	OptionalSampleCostEst  *float64  `json:"optional_sample_cost_estimate_usd,omitempty"`
	LastDataUpdate         time.Time `json:"last_data_update"`
	WorkloadContextNote    string    `json:"workload_context_note"`
	FollowUpChecklist      []string  `json:"follow_up_checklist"`
}

// UtilizationHistoryPoint represents a cluster-wide historical utilization sample across fresh GPUs.
type UtilizationHistoryPoint struct {
	Timestamp             time.Time `json:"timestamp"`
	MeanGPUUtilPercent    float64   `json:"mean_gpu_util_percent"`
	MeanMemCopyPercent    float64   `json:"mean_mem_copy_util_percent"`
	MeanFBUsedPercent     float64   `json:"mean_fb_used_percent"`
	AllocatedGPUsObserved int       `json:"allocated_gpus_observed"`
}

// CapacityMethodology documents the exact formulas and caveats used in the capacity report.
type CapacityMethodology struct {
	UtilThresholdPercent        float64  `json:"util_threshold_percent"`
	MinWindowMinutes            float64  `json:"min_window_minutes"`
	MinSamplesRequired          int      `json:"min_samples_required"`
	FormulaSummary              string   `json:"formula_summary"`
	StepByStepCalculation       []string `json:"step_by_step_calculation"`
	NonWasteDisclaimer          string   `json:"non_waste_disclaimer"`
	MissingMappingPolicy        string   `json:"missing_mapping_policy"`
	OptionalSampleHourlyRateUSD *float64 `json:"optional_sample_hourly_rate_usd,omitempty"`
	OptionalCostEstimateLabel   string   `json:"optional_cost_estimate_label,omitempty"`
}

// CapacityReport is the complete GPU capacity and utilization intelligence response.
type CapacityReport struct {
	ClusterName                  string                    `json:"cluster_name"`
	ScenarioID                   string                    `json:"scenario_id"`
	DataMode                     string                    `json:"data_mode"`
	GeneratedAt                  time.Time                 `json:"generated_at"`
	TotalCapacityGPUs            int                       `json:"total_capacity_gpus"`
	TotalAllocatableGPUs         int                       `json:"total_allocatable_gpus"`
	UnavailableHardwareGPUs      int                       `json:"unavailable_hardware_gpus"`
	TotalAllocatedGPUs           int                       `json:"total_allocated_gpus"`
	TotalFreeAllocatableGPUs     int                       `json:"total_free_allocatable_gpus"`
	PendingRequestedGPUs         int                       `json:"pending_requested_gpus"`
	ClusterMeanGPUUtilPercent    *float64                  `json:"cluster_mean_gpu_util_percent,omitempty"`
	ClusterMeanFBUsedPercent     *float64                  `json:"cluster_mean_fb_used_percent,omitempty"`
	TotalObservedAllocatedGPUHrs float64                   `json:"total_observed_allocated_gpu_hours"`
	ObservedLowUtilGPUHours      float64                   `json:"observed_low_util_gpu_hours"`
	OptionalLowUtilSampleCostUSD *float64                  `json:"optional_low_util_sample_cost_usd,omitempty"`
	TelemetryFreshGPUs           int                       `json:"telemetry_fresh_gpus"`
	TelemetryStaleGPUs           int                       `json:"telemetry_stale_gpus"`
	MappedAllocatedGPUs          int                       `json:"mapped_allocated_gpus"`
	UnmappedAllocatedGPUs        int                       `json:"unmapped_allocated_gpus"`
	PerJobAttributionComplete    bool                      `json:"per_job_attribution_complete"`
	AttributionBlindSpotWarning  string                    `json:"attribution_blind_spot_warning,omitempty"`
	Nodes                        []NodeCapacityBreakdown   `json:"nodes"`
	PendingWorkloads             []PendingWorkloadSummary  `json:"pending_workloads"`
	LowUtilizationWorkloads      []LowUtilPodWindow        `json:"low_utilization_workloads"`
	HistoricalUtilization        []UtilizationHistoryPoint `json:"historical_utilization"`
	Methodology                  CapacityMethodology       `json:"methodology"`
}

// OverviewResponse aggregates key fleet reliability and capacity indicators for the Overview page.
type OverviewResponse struct {
	ClusterName          string         `json:"cluster_name"`
	ScenarioID           string         `json:"scenario_id"`
	ScenarioName         string         `json:"scenario_name"`
	ScenarioDescription  string         `json:"scenario_description"`
	DataMode             string         `json:"data_mode"`
	CollectedAt          time.Time      `json:"collected_at"`
	FleetHealthStatus    string         `json:"fleet_health_status"` // "healthy", "warning", "critical", "telemetry_blind_spot"
	FleetHealthHeadline  string         `json:"fleet_health_headline"`
	ActiveIncidentCounts map[string]int `json:"active_incident_counts"`
	CapacitySummary      CapacityReport `json:"capacity_summary"`
	ActiveIncidents      []Incident     `json:"active_incidents"`
	Sources              []SourceHealth `json:"sources"`
}

// ============================================================================
// Crash Timeline (GPU Crash Timeline & FinOps wedge)
// ============================================================================

// TimelineSource names the layer a TimelineEvent was observed at.
type TimelineSource string

const (
	TimelineSourceContainer  TimelineSource = "container"
	TimelineSourceKubernetes TimelineSource = "kubernetes"
	TimelineSourceGPU        TimelineSource = "gpu"
)

// TimelinePrecision records how exactly a TimelineEvent's OccurredAt is known.
//
// GPU Lens collects by polling (Kubernetes is floored at 15s, DCGM at 5s, and dcgm-exporter has its own
// collection interval on top of that). An event discovered by a scrape therefore has an occurrence time that
// is only bounded, not exact. Rendering a relative offset like "-3s" from a bounded observation would be
// fabricated precision, which contradicts ADR-002 and the project's "missing data is never healthy" rule, so
// every event carries both timestamps and says which kind it is.
type TimelinePrecision string

const (
	// PrecisionExact: the source reported the instant itself (container finishedAt/startedAt,
	// Kubernetes event firstTimestamp/lastTimestamp).
	PrecisionExact TimelinePrecision = "exact"
	// PrecisionPollBounded: GPU Lens inferred the event from a change between two scrapes. The true
	// occurrence lies somewhere in (ObservedAt-UncertaintySeconds, ObservedAt].
	PrecisionPollBounded TimelinePrecision = "poll_bounded"
)

// TimelineEvent is one timestamped fact on a crash timeline, from any of the three layers.
type TimelineEvent struct {
	ID       string         `json:"id"`
	Source   TimelineSource `json:"source"`
	Severity Severity       `json:"severity"`

	// OccurredAt is when the event actually happened, as well as GPU Lens can know it (UTC).
	OccurredAt time.Time `json:"occurred_at"`
	// ObservedAt is when GPU Lens learned about it (UTC). Equal to OccurredAt for exact events.
	ObservedAt time.Time `json:"observed_at"`
	// Precision says whether OccurredAt is authoritative or bounded by the polling interval.
	Precision TimelinePrecision `json:"precision"`
	// UncertaintySeconds is the width of the window OccurredAt could fall in (0 when exact).
	UncertaintySeconds float64 `json:"uncertainty_seconds"`

	Node      string `json:"node,omitempty"`
	Namespace string `json:"namespace,omitempty"`
	Pod       string `json:"pod,omitempty"`
	Container string `json:"container,omitempty"`
	GPUUUID   string `json:"gpu_uuid,omitempty"`

	// Code is the stable machine-readable marker, for example "ExitCode:137", "XID:79", "OOMKilled",
	// "Evicted", "Health:FAIL", "ECC_DBE:+2", "Throttle:thermal".
	Code    string `json:"code"`
	Summary string `json:"summary"`
	// Details carries the raw supporting values for the expandable drawer. Never secrets.
	Details map[string]string `json:"details,omitempty"`
}

// DedupKey is the identity used to suppress repeated reports of the same fact inside one dedup window.
// Scrape loops re-report a standing condition on every cycle; without this a stuck XID floods the store.
func (e TimelineEvent) DedupKey() string {
	return strings.Join([]string{string(e.Source), e.Code, e.Namespace, e.Pod, e.Container, e.GPUUUID, e.Node}, "|")
}

// RootCause is the deterministic verdict of the crash correlator, in strict priority order.
type RootCause string

const (
	RootCauseGPUFault     RootCause = "gpu_hardware_fault"
	RootCauseOOMKilled    RootCause = "container_oom_killed"
	RootCauseEviction     RootCause = "kubernetes_eviction_or_node_failure"
	RootCauseAppError     RootCause = "application_or_cuda_error"
	RootCauseUndetermined RootCause = "undetermined"
)

// RootCauseLabel returns the operator-facing name of a root cause.
func RootCauseLabel(rc RootCause) string {
	switch rc {
	case RootCauseGPUFault:
		return "GPU hardware fault"
	case RootCauseOOMKilled:
		return "Container OOMKilled"
	case RootCauseEviction:
		return "Kubernetes eviction / node failure"
	case RootCauseAppError:
		return "Application or CUDA runtime error"
	default:
		return "Undetermined"
	}
}

// TimelineAnchor says what the timeline is built around.
type TimelineAnchor string

const (
	// AnchorCrash: a container terminated, and CrashTime is its finishedAt.
	AnchorCrash TimelineAnchor = "crash"
	// AnchorStall: nothing exited. The workload holds its GPUs with VRAM resident and ~zero SM
	// utilization — the classic multi-node NCCL hang, which produces no exit code at all.
	AnchorStall TimelineAnchor = "stall"
)

// CrashTimeline is one correlated GPU workload failure: the crash itself plus every container, Kubernetes
// and GPU event around it, in one chronological list.
type CrashTimeline struct {
	ID        string         `json:"id"`
	Anchor    TimelineAnchor `json:"anchor"`
	Pod       string         `json:"pod"`
	Namespace string         `json:"namespace"`
	Node      string         `json:"node"`
	Container string         `json:"container,omitempty"`
	OwnerKind string         `json:"owner_kind,omitempty"`
	OwnerName string         `json:"owner_name,omitempty"`

	GPUUUIDs []string `json:"gpu_uuids"`
	GPUModel string   `json:"gpu_model"`
	GPUCount int      `json:"gpu_count"`

	StartedAt time.Time `json:"started_at"`
	// CrashTime is finishedAt for a crash anchor, or the moment the stall was first confirmed.
	CrashTime         time.Time `json:"crash_time"`
	RunSeconds        float64   `json:"run_seconds"`
	ExitCode          *int      `json:"exit_code,omitempty"`
	TerminationReason string    `json:"termination_reason,omitempty"`
	RestartCount      int       `json:"restart_count"`

	LikelyRootCause  RootCause `json:"likely_root_cause"`
	RootCauseLabel   string    `json:"root_cause_label"`
	RootCauseBasis   string    `json:"root_cause_basis"`
	RootCauseRuleRef string    `json:"root_cause_rule_ref,omitempty"`
	// RootCauseConfidence uses the EvidenceStrength rubric rather than a percentage. ADR-002 rejects
	// probabilistic confidence scores, so a crash timeline grades its verdict the same way a rule does.
	RootCauseConfidence EvidenceStrength `json:"root_cause_confidence"`

	// EstimatedWastedCostUSD is run_hours * gpu_count * hourly_rate. Nil when no rate is configured for
	// this GPU model: an unknown cost is reported as unknown, never as zero.
	EstimatedWastedCostUSD *float64 `json:"estimated_wasted_cost_usd,omitempty"`
	CostBasis              string   `json:"cost_basis,omitempty"`

	// CoverageGaps lists the reasons this timeline may be incomplete — GPU Lens was not running for part
	// of the window, Kubernetes events had already passed their TTL, DCGM was unreachable, and so on.
	CoverageGaps []string        `json:"coverage_gaps,omitempty"`
	Events       []TimelineEvent `json:"events"`

	DataMode    string    `json:"data_mode"`
	ClusterName string    `json:"cluster_name,omitempty"`
	GeneratedAt time.Time `json:"generated_at"`
}

// TimelineSummary is the compact crash-feed row: everything the left rail shows, without the event list.
type TimelineSummary struct {
	ID                     string           `json:"id"`
	Anchor                 TimelineAnchor   `json:"anchor"`
	Pod                    string           `json:"pod"`
	Namespace              string           `json:"namespace"`
	Node                   string           `json:"node"`
	GPUCount               int              `json:"gpu_count"`
	GPUModel               string           `json:"gpu_model"`
	CrashTime              time.Time        `json:"crash_time"`
	RunSeconds             float64          `json:"run_seconds"`
	ExitCode               *int             `json:"exit_code,omitempty"`
	TerminationReason      string           `json:"termination_reason,omitempty"`
	LikelyRootCause        RootCause        `json:"likely_root_cause"`
	RootCauseLabel         string           `json:"root_cause_label"`
	RootCauseConfidence    EvidenceStrength `json:"root_cause_confidence"`
	EstimatedWastedCostUSD *float64         `json:"estimated_wasted_cost_usd,omitempty"`
	EventCount             int              `json:"event_count"`
	HasCoverageGaps        bool             `json:"has_coverage_gaps"`
}

// Summarize reduces a CrashTimeline to its crash-feed row.
func (t *CrashTimeline) Summarize() TimelineSummary {
	return TimelineSummary{
		ID: t.ID, Anchor: t.Anchor, Pod: t.Pod, Namespace: t.Namespace, Node: t.Node,
		GPUCount: t.GPUCount, GPUModel: t.GPUModel, CrashTime: t.CrashTime, RunSeconds: t.RunSeconds,
		ExitCode: t.ExitCode, TerminationReason: t.TerminationReason,
		LikelyRootCause: t.LikelyRootCause, RootCauseLabel: t.RootCauseLabel,
		RootCauseConfidence: t.RootCauseConfidence, EstimatedWastedCostUSD: t.EstimatedWastedCostUSD,
		EventCount: len(t.Events), HasCoverageGaps: len(t.CoverageGaps) > 0,
	}
}

// TimelineListResponse is the payload of GET /api/v1/live/timelines.
type TimelineListResponse struct {
	GeneratedAt         time.Time         `json:"generated_at"`
	DataMode            string            `json:"data_mode"`
	RetentionHours      float64           `json:"retention_hours"`
	WindowHours         float64           `json:"window_hours"`
	Total               int               `json:"total"`
	Returned            int               `json:"returned"`
	StoredEvents        int               `json:"stored_events"`
	CoverageGaps        []string          `json:"coverage_gaps,omitempty"`
	Timelines           []TimelineSummary `json:"timelines"`
	AvailableRootCauses []string          `json:"available_root_causes"`
	Namespaces          []string          `json:"namespaces"`
	Nodes               []string          `json:"nodes"`
}
