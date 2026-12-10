#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Installs GPU Lens from its GitHub release on Linux and macOS.
#
#   curl -sSfL https://raw.githubusercontent.com/Sievehouse/gpu-lens/main/install.sh | sh
#   wget -qO-  https://raw.githubusercontent.com/Sievehouse/gpu-lens/main/install.sh | sh
#
# GPULENS_VERSION  release to install, for example v0.2.0 (default: the latest)
# GPULENS_BIN_DIR  folder for the program (default: ~/.local/bin)

set -eu

die() {
	echo "gpulens install: $*" >&2
	exit 1
}

fetch() { # url destination
	if command -v curl >/dev/null 2>&1; then
		curl -fsSL -o "$2" "$1" || die "could not download $1"
	elif command -v wget >/dev/null 2>&1; then
		wget -q -O "$2" "$1" || die "could not download $1"
	else
		die "curl or wget is needed"
	fi
}

# Everything runs from main so that a half-downloaded script does nothing.
main() {
	repo="Sievehouse/gpu-lens"
	bin_dir="${GPULENS_BIN_DIR:-$HOME/.local/bin}"
	version="${GPULENS_VERSION:-}"

	case "$(uname -s)" in
	Linux) os=linux ;;
	Darwin) os=darwin ;;
	*) die "unsupported system $(uname -s); on Windows use install.ps1" ;;
	esac
	case "$(uname -m)" in
	x86_64 | amd64) arch=amd64 ;;
	aarch64 | arm64) arch=arm64 ;;
	*) die "unsupported processor $(uname -m)" ;;
	esac

	tmp=$(mktemp -d)
	trap 'rm -rf "$tmp"' EXIT

	if [ -z "$version" ]; then
		fetch "https://api.github.com/repos/$repo/releases/latest" "$tmp/latest.json"
		version=$(sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$tmp/latest.json" | head -n 1)
		[ -n "$version" ] || die "could not find the latest release; set GPULENS_VERSION"
	fi
	number="${version#v}"
	[ "$number" != "0.1.0" ] || die "v0.1.0 only runs from its unpacked folder; this script needs v0.2.0 or newer"

	archive="gpu-lens_${number}_${os}_${arch}.tar.gz"
	base="https://github.com/$repo/releases/download/v$number"
	echo "Downloading $archive"
	fetch "$base/$archive" "$tmp/$archive"
	fetch "$base/checksums.txt" "$tmp/checksums.txt"

	expected=$(awk -v f="$archive" '$2 == f { print $1 }' "$tmp/checksums.txt")
	[ -n "$expected" ] || die "$archive is not listed in checksums.txt"
	if command -v sha256sum >/dev/null 2>&1; then
		actual=$(sha256sum "$tmp/$archive" | awk '{ print $1 }')
	elif command -v shasum >/dev/null 2>&1; then
		actual=$(shasum -a 256 "$tmp/$archive" | awk '{ print $1 }')
	else
		die "sha256sum or shasum is needed to verify the download"
	fi
	[ "$actual" = "$expected" ] || die "checksum mismatch for $archive; nothing was installed"

	tar -xzf "$tmp/$archive" -C "$tmp" gpulens
	mkdir -p "$bin_dir"
	cp "$tmp/gpulens" "$bin_dir/gpulens.new"
	chmod 755 "$bin_dir/gpulens.new"
	mv -f "$bin_dir/gpulens.new" "$bin_dir/gpulens"

	echo "Installed GPU Lens $number to $bin_dir/gpulens"
	case ":$PATH:" in
	*":$bin_dir:"*) command_name=gpulens ;;
	*)
		command_name="$bin_dir/gpulens"
		echo "$bin_dir is not in your PATH. To type just 'gpulens', add this to your shell profile:"
		echo "  export PATH=\"$bin_dir:\$PATH\""
		;;
	esac
	echo "Start it with:  $command_name -listen 127.0.0.1:8080"
}

main "$@"
