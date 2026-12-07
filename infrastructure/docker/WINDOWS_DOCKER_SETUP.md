# Windows Docker Desktop & Live Infrastructure Setup Guide

## 1. Current Host Audit Findings (2026-12-07)
- **OS**: Microsoft Windows 10 Pro `10.0.19045` (64-bit)
- **CPU**: Intel Core i3-2130 @ 3.40GHz
- **Hardware Virtualization (`VirtualizationFirmwareEnabled`)**: `False` (**Blocker**)
- **WSL2**: Not configured
- **Docker Desktop / Engine / Compose**: Not installed

## 2. Required System Settings & Installation Steps

1. **Enable Hardware Virtualization in BIOS/UEFI**:
   - Reboot into BIOS/UEFI setup.
   - Enable **Intel Virtualization Technology (VT-x)** (and **VT-d** if present).
   - Save and reboot into Windows.
   - Verify in PowerShell:
     ```powershell
     (Get-CimInstance Win32_Processor).VirtualizationFirmwareEnabled
     ```
     Must return `True`.

2. **Enable WSL2 & Virtual Machine Platform (Run PowerShell as Administrator)**:
   ```powershell
   wsl --install
   wsl --set-default-version 2
   ```
   Reboot if prompted, then verify `wsl --status`.

3. **Install Docker Desktop for Windows**:
   - Download Docker Desktop from https://www.docker.com/products/docker-desktop/
   - During installation, keep **Use WSL 2 instead of Hyper-V** checked.
   - Start Docker Desktop and verify:
     ```powershell
     docker --version
     docker compose version
     ```

## 3. Phase 2 Live Infrastructure Verification Commands

Once Docker Desktop is running:

```powershell
cd infrastructure/docker
# Create infrastructure/docker/.env with strong random secrets (see infrastructure/docker/README.md)
docker compose config
docker compose up -d --build
docker compose ps
```

Verify live services and migrations `001`–`005`:
```powershell
docker compose exec -T postgres psql -U admost_user -d admost_db -c "\dt"
docker compose exec -T redis redis-cli ping
curl.exe -s http://localhost:4000/health
curl.exe -s http://localhost:4000/metrics
```
