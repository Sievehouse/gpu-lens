// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package capacity

import (
	"math"
	"testing"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
)

func TestHistoricalVRAMFallback(t *testing.T) {
	baseTime := time.Date(2026, 10, 18, 12, 0, 0, 0, time.UTC)

	tests := []struct {
		name string
		used float64
		free float64
	}{
		{"L4_24GB", 12288, 12288},
		{"A100_40GB", 20480, 20480},
		{"H100_80GB", 40960, 40960},
		{"H200_141GB", 72192, 72192},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {

			sample := domain.GPUMetricPoint{
				Timestamp:      baseTime.Add(-10 * time.Second),
				GPUUtilPercent: 50,
				FBUsedMiB:      tc.used,
				FBFreeMiB:      tc.free,
			}

			snap := &domain.ClusterSnapshot{
				ScenarioID:  "vram-fallback-test",
				ClusterName: "test-gpu",
				DataMode:    "simulated_fixture",
				CollectedAt: baseTime,

				Nodes: []domain.NodeState{
					{
						Name:           "node-1",
						Ready:          true,
						Schedulable:    true,
						GPUCapacity:    1,
						GPUAllocatable: 1,
						GPUAllocated:   1,
					},
				},

				GPUs: []domain.GPUDevice{
					{
						UUID:           "GPU-TEST-1",
						NodeName:       "node-1",
						TotalMemoryMiB: 0,
						LastSampleAt:   sample.Timestamp,
						Latest:         sample,
						Samples:        []domain.GPUMetricPoint{sample},
					},
				},
			}

			rep := BuildReport(
				snap,
				config.DefaultRuleThresholds(),
			)

			if len(rep.HistoricalUtilization) == 0 {
				t.Fatal("No historical utilization data")
			}

			for _, point := range rep.HistoricalUtilization {
				got := point.MeanFBUsedPercent
				want := 50.0

				if math.IsNaN(got) || math.Abs(got-want) > 0.01 {
					t.Errorf("Expected %.2f%%, got %.2f%%", want, got)
				}

				t.Logf("Expected: %.2f%% | Actual: %.2f%%", want, got)
			}
		})
	}
}

func TestHistoricalVRAMMissingMemory(t *testing.T) {
	baseTime := time.Date(2026, 10, 18, 12, 0, 0, 0, time.UTC)

	sample := domain.GPUMetricPoint{
		Timestamp:      baseTime.Add(-10 * time.Second),
		GPUUtilPercent: 50,
		FBUsedMiB:      0,
		FBFreeMiB:      0,
	}

	snap := &domain.ClusterSnapshot{
		ScenarioID:  "missing-memory-test",
		ClusterName: "test-gpu",
		DataMode:    "simulated_fixture",
		CollectedAt: baseTime,

		Nodes: []domain.NodeState{
			{
				Name:           "node-1",
				Ready:          true,
				Schedulable:    true,
				GPUCapacity:    1,
				GPUAllocatable: 1,
				GPUAllocated:   1,
			},
		},

		GPUs: []domain.GPUDevice{
			{
				UUID:           "GPU-TEST-1",
				NodeName:       "node-1",
				TotalMemoryMiB: 0,
				LastSampleAt:   sample.Timestamp,
				Latest:         sample,
				Samples:        []domain.GPUMetricPoint{sample},
			},
		},
	}

	rep := BuildReport(snap, config.DefaultRuleThresholds())

	if len(rep.HistoricalUtilization) == 0 {
		t.Fatal("No historical utilization data")
	}

	for _, point := range rep.HistoricalUtilization {
		got := point.MeanFBUsedPercent

		if math.IsNaN(got) || math.IsInf(got, 0) {
			t.Errorf("Invalid VRAM utilization: %v", got)
		}

		t.Logf("VRAM utilization: %v", got)
	}
}
