"""Cloud cost estimator for deployed workflows, agents, and chatbots."""

# AWS Lambda pricing (us-east-1, 2025)
LAMBDA_PRICE_PER_REQUEST = 0.0000002  # $0.20 per 1M requests
LAMBDA_PRICE_PER_GB_SECOND = 0.0000166667  # ~$0.00001667 per GB-second

# AWS Fargate pricing (us-east-1, 2025)
FARGATE_VCPU_PER_HOUR = 0.04048  # per vCPU-hour
FARGATE_GB_PER_HOUR = 0.004445  # per GB-hour

# CloudFront pricing
CLOUDFRONT_PER_REQUEST = 0.000001  # $1 per 1M requests
CLOUDFRONT_PER_GB_TRANSFER = 0.085

REGION_MULTIPLIERS = {
    "us-east-1": 1.0,
    "us-west-2": 1.0,
    "eu-west-1": 1.08,
    "ap-southeast-1": 1.12,
    "ap-northeast-1": 1.15,  # Tokyo
}


def estimate_serverless_cost(
    invocations_per_month: int,
    avg_duration_ms: int,
    memory_mb: int,
    region: str = "us-east-1",
) -> dict:
    """Estimate monthly cost for serverless (Lambda) deployment."""
    multiplier = REGION_MULTIPLIERS.get(region, 1.0)
    gb_seconds = (memory_mb / 1024) * (avg_duration_ms / 1000) * invocations_per_month
    compute_cost = gb_seconds * LAMBDA_PRICE_PER_GB_SECOND * multiplier
    request_cost = invocations_per_month * LAMBDA_PRICE_PER_REQUEST * multiplier
    total = compute_cost + request_cost
    return {
        "compute_cost": round(compute_cost, 4),
        "request_cost": round(request_cost, 4),
        "total_monthly": round(total, 2),
        "per_invocation": round(total / max(invocations_per_month, 1), 6),
        "region": region,
        "breakdown": f"{memory_mb}MB x {avg_duration_ms}ms x {invocations_per_month:,} invocations",
    }


def estimate_container_cost(
    vcpus: float,
    memory_gb: float,
    hours_per_month: float,
    region: str = "us-east-1",
) -> dict:
    """Estimate monthly cost for container (Fargate) deployment."""
    multiplier = REGION_MULTIPLIERS.get(region, 1.0)
    cpu_cost = vcpus * hours_per_month * FARGATE_VCPU_PER_HOUR * multiplier
    mem_cost = memory_gb * hours_per_month * FARGATE_GB_PER_HOUR * multiplier
    total = cpu_cost + mem_cost
    return {
        "cpu_cost": round(cpu_cost, 2),
        "memory_cost": round(mem_cost, 2),
        "total_monthly": round(total, 2),
        "per_hour": round(total / max(hours_per_month, 1), 4),
        "region": region,
        "breakdown": f"{vcpus} vCPU, {memory_gb}GB RAM, {hours_per_month:.0f}h/month",
    }


def estimate_edge_cost(
    requests_per_month: int,
    avg_response_kb: float,
    region: str = "us-east-1",
) -> dict:
    """Estimate monthly cost for edge (CloudFront + Lambda@Edge) deployment."""
    request_cost = requests_per_month * CLOUDFRONT_PER_REQUEST
    transfer_gb = (requests_per_month * avg_response_kb) / (1024 * 1024)
    transfer_cost = transfer_gb * CLOUDFRONT_PER_GB_TRANSFER
    # Add Lambda@Edge compute
    lambda_cost = requests_per_month * LAMBDA_PRICE_PER_REQUEST * 3  # Edge is ~3x Lambda pricing
    total = request_cost + transfer_cost + lambda_cost
    return {
        "request_cost": round(request_cost, 4),
        "transfer_cost": round(transfer_cost, 4),
        "compute_cost": round(lambda_cost, 4),
        "total_monthly": round(total, 2),
        "per_request": round(total / max(requests_per_month, 1), 8),
        "breakdown": f"{requests_per_month:,} requests, ~{avg_response_kb}KB avg response",
    }


def recommend_deploy_target(resource_type: str, invocations_per_month: int) -> dict:
    """Recommend the best deployment target based on resource type and usage."""
    if resource_type == "workflow":
        return {
            "recommended": "serverless",
            "reason": "Workflows are event-driven with variable load — serverless scales to zero and you only pay per execution",
            "alternatives": ["container"] if invocations_per_month > 100000 else [],
        }
    elif resource_type == "agent":
        if invocations_per_month > 10000:
            return {
                "recommended": "container",
                "reason": "High-volume agents benefit from persistent containers to avoid cold starts and maintain state",
                "alternatives": ["serverless"],
            }
        return {
            "recommended": "serverless",
            "reason": "Low-volume agents are cost-effective on serverless — pay only when running",
            "alternatives": ["container"],
        }
    elif resource_type == "chatbot":
        return {
            "recommended": "edge",
            "reason": "Chatbots need low latency globally — edge deployment puts them close to users",
            "alternatives": ["serverless"],
        }
    return {"recommended": "serverless", "reason": "Default recommendation", "alternatives": []}
