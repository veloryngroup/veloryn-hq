import os
import zipfile
import hashlib
import json

def get_sha256(filepath):
    h = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

script_dir = os.path.dirname(os.path.abspath(__file__))
veloryn_hq = os.path.dirname(script_dir)
root_dir = os.path.dirname(veloryn_hq)
review_dir = os.path.join(root_dir, 'review_exports')
g2_review_dir = os.path.join(review_dir, 'g2_review')

source_zip_path = os.path.join(review_dir, 'VELORYN_G2_SOURCE.zip')
review_zip_path = os.path.join(review_dir, 'VELORYN_G2_REVIEW.zip')

# 1. Package VELORYN_G2_SOURCE.zip
ignore_dirs = {'node_modules', '.git', 'dist', '.wrangler', '.vite', '__pycache__'}
ignore_exts = {'.pyc', '.log'}

print(f"Packaging {source_zip_path}...")
with zipfile.ZipFile(source_zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk(veloryn_hq):
        dirnames[:] = [d for d in dirnames if d not in ignore_dirs]
        for f in filenames:
            ext = os.path.splitext(f)[1]
            if ext in ignore_exts:
                continue
            if f.startswith('.env') and not f.endswith('.example'):
                continue
            full_path = os.path.join(dirpath, f)
            rel_path = os.path.relpath(full_path, root_dir)
            zf.write(full_path, rel_path)

# 2. Package VELORYN_G2_REVIEW.zip
print(f"Packaging {review_zip_path}...")
with zipfile.ZipFile(review_zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
    for f in os.listdir(g2_review_dir):
        full_path = os.path.join(g2_review_dir, f)
        if os.path.isfile(full_path):
            zf.write(full_path, f)

source_hash = get_sha256(source_zip_path)
review_hash = get_sha256(review_zip_path)

manifest = {
    "stage": "G2",
    "status": "AWAITING_REVIEW",
    "git_commit": "eaad2f8",
    "files": {
        "VELORYN_G2_SOURCE.zip": {
            "sha256": source_hash,
            "size_bytes": os.path.getsize(source_zip_path)
        },
        "VELORYN_G2_REVIEW.zip": {
            "sha256": review_hash,
            "size_bytes": os.path.getsize(review_zip_path)
        }
    }
}

manifest_path = os.path.join(review_dir, 'g2_review', 'manifest.json')
with open(manifest_path, 'w', encoding='utf-8') as f:
    json.dump(manifest, f, indent=2)

print("\n--- G2 REVIEW ARTIFACTS GENERATED ---")
print(f"VELORYN_G2_SOURCE.zip: SHA-256 = {source_hash} ({os.path.getsize(source_zip_path)} bytes)")
print(f"VELORYN_G2_REVIEW.zip: SHA-256 = {review_hash} ({os.path.getsize(review_zip_path)} bytes)")
print(f"Manifest written to {manifest_path}")
