"""
Get a Firebase ID token for testing.
Signs in anonymously (demo user) — no email/password needed.

Usage:
  python tests/get_token.py

  # Then use the token:
  python tests/test_all.py --token $(python tests/get_token.py)

Requires: requests
"""

import os
import requests
import sys

# Firebase web API key is public-by-design (gated by Firebase Auth rules,
# not key secrecy) — see src/lib/firebase.ts. Env override lets staging /
# alternate-project test runs point elsewhere.
FIREBASE_API_KEY = (
    os.environ.get("FIREBASE_API_KEY")
    or os.environ.get("VITE_FIREBASE_API_KEY")
    or "AIzaSyC9hqzATBmnwUKm4F0b8GLXvIASoQbwXbA"
)

def get_anonymous_token():
    """Sign in anonymously to Firebase and return an ID token."""
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:signUp?key={FIREBASE_API_KEY}"
    res = requests.post(url, json={"returnSecureToken": True}, timeout=10)
    if res.status_code != 200:
        print(f"Error: {res.status_code} {res.text}", file=sys.stderr)
        sys.exit(1)
    data = res.json()
    return data["idToken"]

def get_token_with_email(email, password):
    """Sign in with email/password and return an ID token."""
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={FIREBASE_API_KEY}"
    res = requests.post(url, json={"email": email, "password": password, "returnSecureToken": True}, timeout=10)
    if res.status_code != 200:
        print(f"Error: {res.status_code} {res.text}", file=sys.stderr)
        sys.exit(1)
    data = res.json()
    return data["idToken"]

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Get Firebase ID token")
    parser.add_argument("--email", help="Email for password auth")
    parser.add_argument("--password", help="Password for password auth")
    args = parser.parse_args()

    if args.email and args.password:
        token = get_token_with_email(args.email, args.password)
    else:
        token = get_anonymous_token()

    # Print just the token (for use in shell substitution)
    print(token)
