# Checks firestore.rules for the film vote: one vote per anonymous user.
# Run: npx firebase-tools emulators:exec --only firestore --project demo-test "python3 scripts/test-firestore-rules.py"
import base64, json, os, urllib.request, urllib.error
H = os.environ.get('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8080')
P = 'demo-test'; D = f'projects/{P}/databases/(default)/documents'
def tok(uid):
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    return b({'alg': 'none', 'typ': 'JWT'}) + '.' + b({'sub': uid, 'user_id': uid, 'aud': P, 'iss': f'https://securetoken.google.com/{P}',
             'iat': 1, 'exp': 9999999999, 'firebase': {'sign_in_provider': 'anonymous'}}) + '.'
def call(method, path, body=None, uid=None, owner=False):
    h = {'Content-Type': 'application/json'}
    if owner: h['Authorization'] = 'Bearer owner'
    elif uid: h['Authorization'] = 'Bearer ' + tok(uid)
    r = urllib.request.Request(f'http://{H}/v1/{path}', data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code
def inc(f, d): return {'update': {'name': f'{D}/films/{f}', 'fields': {}}, 'updateMask': {'fieldPaths': []},
                       'updateTransforms': [{'fieldPath': 'votes', 'increment': {'integerValue': str(d)}}], 'currentDocument': {'exists': True}}
def setvote(u, f): return {'update': {'name': f'{D}/votes/{u}', 'fields': {'film': {'stringValue': f}}}}
def delvote(u): return {'delete': f'{D}/votes/{u}'}
def film(f, title='x', votes=0): return {'update': {'name': f'{D}/films/{f}', 'fields': {'title': {'stringValue': title}, 'votes': {'integerValue': str(votes)}}}, 'currentDocument': {'exists': False}}
def commit(writes, uid=None, owner=False): return call('POST', f'{D}:commit', {'writes': writes}, uid, owner)
def votes(f):
    r = urllib.request.Request(f'http://{H}/v1/{D}/films/{f}', headers={'Authorization': 'Bearer owner'})
    return int(json.load(urllib.request.urlopen(r))['fields']['votes']['integerValue'])
ok = 0
def check(name, got, want):
    global ok
    good = (got == 200) == want; ok += good
    print(('PASS' if good else 'FAIL'), name, got)
    assert good, name
check('anonymous create film without login is refused', commit([film('f0')]), False)
check('signed-in user adds films', commit([film('f1'), film('f2'), film('f3')], 'A'), True)
check('film with non-zero votes refused', commit([film('f4', votes=5)], 'A'), False)
check('+1 without a votes doc refused', commit([inc('f1', 1)], 'A'), False)
check('votes doc without +1 refused', commit([setvote('A', 'f1')], 'A'), False)
check('A votes f1', commit([inc('f1', 1), setvote('A', 'f1')], 'A'), True)
check('A votes f1 again refused', commit([inc('f1', 1), setvote('A', 'f1')], 'A'), False)
check('A +1 on f3 while voting f1 refused', commit([inc('f3', 1), setvote('A', 'f3')], 'A'), False)
check('A +2 on f2 refused', commit([inc('f1', -1), inc('f2', 2), setvote('A', 'f2')], 'A'), False)
check('A moves f1 -> f2', commit([inc('f1', -1), inc('f2', 1), setvote('A', 'f2')], 'A'), True)
check('B cannot decrement f2', commit([inc('f2', -1)], 'B'), False)
check('B cannot write A\'s votes doc', commit([inc('f3', 1), setvote('A', 'f3')], 'B'), False)
check('B cannot read A\'s vote', call('GET', f'{D}/votes/A', uid='B'), False)
check('A reads own vote', call('GET', f'{D}/votes/A', uid='A'), True)
check('anyone lists films', call('GET', f'{D}/films'), True)
check('A takes the vote back', commit([inc('f2', -1), delvote('A')], 'A'), True)
check('A deletes votes doc without -1 refused', commit([inc('f1', 1), setvote('A', 'f1')], 'A') == 200 and commit([delvote('A')], 'A'), False)
commit([film('old', votes=5)], owner=True)
check('legacy count cannot be decremented', commit([inc('old', -1)], 'C'), False)
check('admin-deleted film releases the vote', commit([{'delete': f'{D}/films/f1'}], owner=True) == 200 and commit([inc('f3', 1), setvote('A', 'f3')], 'A'), True)
print('counts', {f: votes(f) for f in ['f2', 'f3', 'old']}, f'{ok} checks passed')
assert {f: votes(f) for f in ['f2', 'f3', 'old']} == {'f2': 0, 'f3': 1, 'old': 5}
