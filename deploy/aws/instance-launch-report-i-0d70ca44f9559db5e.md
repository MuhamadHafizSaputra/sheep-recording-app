# EC2 Instance Launch Report — Sheep Recording Backend

- **Generated:** 2026-12-19 05:37 UTC (12:37 WIB)
- **Launch Status:** Success (`2/2` status checks passed)
- **CloudFormation Stack:** `sheep-recording-prod` (`ap-southeast-1`)
- **Template:** `deploy/aws/ec2-stack.yaml`

---

## Executive Summary

| Field | Verified Value |
|---|---|
| **Instance Name** | `sheep-recording-prod-ec2` |
| **Instance ID** | `i-0d70ca44f9559db5e` |
| **Instance Type** | `t4g.small` (Graviton2 ARM64, 2 vCPU, 2 GB RAM, `standard` CPU credits) |
| **Operating System / AMI** | Ubuntu Server 24.04 LTS ARM64 (`ami-0a19153ceae6156c2`) |
| **Region / AZ** | `ap-southeast-1` (Singapore) / `ap-southeast-1a` |
| **Elastic IP (Public)** | `52.77.106.251` (`eipalloc-0131eb9a82c25de6b`) |
| **Private IP** | `172.31.35.44` |
| **EC2 Status Checks** | System: `ok` · Instance: `ok` |
| **SSM Agent Status** | `Online` (v3.3.4793.0) |
| **Bootstrap Status** | `cloud-init: done` (`Docker 29.10.2`, `Docker Compose v5.8.1`, `2.0 GiB` swap, `24 GB` free disk) |

---

## Infrastructure & Security Configuration

### Network
- **VPC:** `vpc-0243c9e615f56cc77` (default VPC, `172.31.0.0/16`)
- **Subnet:** `subnet-0d11dd7837cad366e` (`ap-southeast-1a`, public subnet via `igw-0d28ceca0850f9c46`)
- **Security Group:** `sg-0eceaaffddbfb15ee` (`sheep-recording-prod-sg`)
  - Inbound `TCP 80` (`0.0.0.0/0`) — Let's Encrypt ACME HTTP-01 & HTTPS redirect
  - Inbound `TCP 443` (`0.0.0.0/0`) — HTTPS production API (Expo app + ESP32)
  - Inbound `UDP 443` (`0.0.0.0/0`) — HTTP/3 QUIC for Caddy
  - **Closed:** Port `22` (SSH), port `3000` (Next.js internal), ports `5432`/`6543` (PostgreSQL)
  - Outbound: All outbound allowed

### Storage
- **Root EBS Volume:** `vol-0ce93c2426d5ed534` (`/dev/sda1`)
  - Size / Type: `30 GB gp3` (`3000 IOPS`, `125 MB/s`)
  - Encrypted: `true` (AWS-managed KMS key)
  - Delete on Termination: `false` (data preserved if instance is terminated)
  - Tags propagated from instance
- **Swapfile:** `2.0 GiB` at `/swapfile` (persisted in `/etc/fstab`)

### IAM & Hardening
- **IAM Role:** `arn:aws:iam::605546643794:role/sheep-recording-prod-BackendRole-iSQ3mCRywGYT`
- **IAM Instance Profile:** `sheep-recording-prod-BackendInstanceProfile-2qeikGtOAxhL`
- **Attached Policy:** `AmazonSSMManagedInstanceCore` (least privilege; no `.pem` key pair)
- **IMDSv2:** Enforced (`HttpTokens: required`, `HttpPutResponseHopLimit: 1`, `HttpEndpoint: enabled`)
- **Termination Protection:** Enabled (`DisableApiTermination: true`)
- **Monitoring:** Basic 5-minute CloudWatch monitoring (`Monitoring: disabled` for detailed 1-min billing)

---

## Cost & Free Credit Safety (`ap-southeast-1`)

- **AWS Account Plan:** `FREE` (`ACTIVE`), **$160.00 USD** remaining credits through **May 13, 2027** (~4.8 months).
- **Existing Budget:** `CapstoneBudget` ($80.00/month limit, $0.00 spent).
- **Monthly Estimate (730 hrs/mo):**
  - `t4g.small`: $15.48/mo on-demand (**$0** under AWS Graviton `t4g.small` 750 hrs/mo free trial through Dec 31, 2027)
  - `30 GB gp3` EBS: $2.88/mo
  - Public IPv4 / Elastic IP: $3.65/mo
  - **Expected credit burn:** ~$6.53/mo during `t4g.small` free trial (~$31.34 total through May 2027) — or ~$22.01/mo worst-case on-demand (~$105.65 total through May 2027), well under your **$160.00** credits.
- **Guardrails active:** `CpuCredits: standard` (no surprise burst overage), basic monitoring (free), no NAT Gateway / ALB / RDS, and `FREE` account plan prevents charging past your credits unless you explicitly upgrade to a Paid plan.

---

## How to Connect (SSM Session Manager)

### Option 1 — AWS Console (works immediately in browser, no install)
1. Open **AWS Console → EC2 → Instances** (`ap-southeast-1`).
2. Select `sheep-recording-prod-ec2` (`i-0d70ca44f9559db5e`).
3. Click **Connect → Session Manager → Connect**.
4. Switch to the `ubuntu` user (which is already in the `docker` group):
   ```bash
   sudo su - ubuntu
   cd /opt/sheep-recording
   ```

### Option 2 — Local PowerShell CLI
Install the [AWS Session Manager Plugin for Windows](https://docs.aws.amazon.com/systems-manager/latest/userguide/install-plugin-windows.html) once, then run:
```powershell
aws ssm start-session --target i-0d70ca44f9559db5e --region ap-southeast-1 --profile hafiz
```

---

## Next Steps (from `aws-and-supabase-setup.md`)

1. **DNS A-Record:** Point your `API_DOMAIN` (e.g. `api-domba.<your-domain>`) to `52.77.106.251` with **DNS only** (disable Cloudflare orange-cloud proxy so ESP32 sees Let's Encrypt **ISRG Root X1** directly).
2. **Supabase Cloud (`ap-southeast-1`):** Create the project, confirm `sheep_recording` is NOT in Exposed Schemas, run `npm run db:migrate` using the Session Pooler (`:5432`), and seed production `farms`, `farm_members`, and `scales` (using SHA-256 hex hash only).
3. **Deploy Backend on EC2:** Clone `Sheep-Recording-App` into `/opt/sheep-recording`, create `deploy/aws/.env.prod` (`chmod 600`, include `PG_POOL_MAX=8`), and start:
   ```bash
   cd /opt/sheep-recording/deploy/aws
   docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
   ```
4. **Verify TLS & Health:** Check `openssl s_client` for `ISRG Root X1`, `GET https://<API_DOMAIN>/api/v1/health`, and `POST /api/v1/device/poll` negative `401` test.

---

## Management Commands

```powershell
# Check instance status
aws ec2 describe-instances --instance-ids i-0d70ca44f9559db5e --region ap-southeast-1 --profile hafiz

# Stop instance when not needed (stops compute billing; EBS + EIP still accrue small storage/IPv4 fees)
aws ec2 stop-instances --instance-ids i-0d70ca44f9559db5e --region ap-southeast-1 --profile hafiz

# Start instance (Elastic IP 52.77.106.251 stays attached)
aws ec2 start-instances --instance-ids i-0d70ca44f9559db5e --region ap-southeast-1 --profile hafiz

# Create AMI backup without rebooting
aws ec2 create-image --instance-id i-0d70ca44f9559db5e --name "sheep-recording-prod-backup-YYYYMMDD" --no-reboot --region ap-southeast-1 --profile hafiz
```
