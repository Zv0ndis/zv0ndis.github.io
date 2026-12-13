# Checks firestore.rules for the film vote: one vote per Discord account.
# Run: npx firebase-tools emulators:exec --only firestore --project demo-test "python3 scripts/test-firestore-rules.py"
import base64, json, os, urllib.request, urllib.error
H = os.environ.get('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8080')
P = 'demo-test'; D = f'projects/{P}/databases/(default)/documents'
G = '369526274433089546'
def tok(uid, provider='custom', guild=G):
    b = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    return b({'alg': 'none', 'typ': 'JWT'}) + '.' + b({'sub': uid, 'user_id': uid, 'aud': P, 'iss': f'https://securetoken.google.com/{P}',
             'iat': 1, 'exp': 9999999999, 'firebase': {'sign_in_provider': provider}, **({'guild': guild} if guild else {})}) + '.'
def call(method, path, body=None, uid=None, owner=False, provider='custom', guild=G):
    h = {'Content-Type': 'application/json'}
    if owner: h['Authorization'] = 'Bearer owner'
    elif uid: h['Authorization'] = 'Bearer ' + tok(uid, provider, guild)
    r = urllib.request.Request(f'http://{H}/v1/{path}', data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code
def inc(f, d): return {'update': {'name': f'{D}/films/{f}', 'fields': {}}, 'updateMask': {'fieldPaths': []},
                       'updateTransforms': [{'fieldPath': 'votes', 'increment': {'integerValue': str(d)}}], 'currentDocument': {'exists': True}}
def setvote(u, f): return {'update': {'name': f'{D}/votes/{u}', 'fields': {'film': {'stringValue': f}}}}
def delvote(u): return {'delete': f'{D}/votes/{u}'}
def film(f, title='x', votes=0): return {'update': {'name': f'{D}/films/{f}', 'fields': {'title': {'stringValue': title}, 'votes': {'integerValue': str(votes)}}}, 'currentDocument': {'exists': False}}
def commit(writes, uid=None, owner=False, provider='custom', guild=G): return call('POST', f'{D}:commit', {'writes': writes}, uid, owner, provider, guild)
def votes(f):
    r = urllib.request.Request(f'http://{H}/v1/{D}/films/{f}', headers={'Authorization': 'Bearer owner'})
    return int(json.load(urllib.request.urlopen(r))['fields']['votes']['integerValue'])
ok = 0
def check(name, got, want):
    global ok
    good = (got == 200) == want; ok += good
    print(('PASS' if good else 'FAIL'), name, got)
    assert good, name
check('create film without login is refused', commit([film('f0')]), False)
check('anonymous Firebase user cannot add a film', commit([film('f0')], 'anon1', provider='anonymous'), False)
check('custom token with a non-Discord uid cannot add a film', commit([film('f0')], 'YPqsyWcDjySxzGkI7BvpfROrlb92'), False)
check('session without the server claim cannot add a film', commit([film('f0')], 'discord:65', guild=None), False)
check('session for another server cannot add a film', commit([film('f0')], 'discord:65', guild='1'), False)
check('signed-in user adds films', commit([film('f1'), film('f2'), film('f3')], 'discord:65'), True)
check('film with non-zero votes refused', commit([film('f4', votes=5)], 'discord:65'), False)
check('+1 without a votes doc refused', commit([inc('f1', 1)], 'discord:65'), False)
check('votes doc without +1 refused', commit([setvote('discord:65', 'f1')], 'discord:65'), False)
check('anonymous Firebase user cannot vote', commit([inc('f1', 1), setvote('anon1', 'f1')], 'anon1', provider='anonymous'), False)
check('A votes f1', commit([inc('f1', 1), setvote('discord:65', 'f1')], 'discord:65'), True)
check('A votes f1 again refused', commit([inc('f1', 1), setvote('discord:65', 'f1')], 'discord:65'), False)
check('A +1 on f3 while voting f1 refused', commit([inc('f3', 1), setvote('discord:65', 'f3')], 'discord:65'), False)
check('A +2 on f2 refused', commit([inc('f1', -1), inc('f2', 2), setvote('discord:65', 'f2')], 'discord:65'), False)
check('A moves f1 -> f2', commit([inc('f1', -1), inc('f2', 1), setvote('discord:65', 'f2')], 'discord:65'), True)
check('B cannot decrement f2', commit([inc('f2', -1)], 'discord:66'), False)
check('B cannot write A\'s votes doc', commit([inc('f3', 1), setvote('discord:65', 'f3')], 'discord:66'), False)
check('B cannot read A\'s vote', call('GET', f'{D}/votes/discord:65', uid='discord:66'), False)
check('A reads own vote', call('GET', f'{D}/votes/discord:65', uid='discord:65'), True)
check('anyone lists films', call('GET', f'{D}/films'), True)
check('A takes the vote back', commit([inc('f2', -1), delvote('discord:65')], 'discord:65'), True)
check('A deletes votes doc without -1 refused', commit([inc('f1', 1), setvote('discord:65', 'f1')], 'discord:65') == 200 and commit([delvote('discord:65')], 'discord:65'), False)
commit([film('old', votes=5)], owner=True)
check('legacy count cannot be decremented', commit([inc('old', -1)], 'discord:67'), False)
check('admin-deleted film releases the vote', commit([{'delete': f'{D}/films/f1'}], owner=True) == 200 and commit([inc('f3', 1), setvote('discord:65', 'f3')], 'discord:65'), True)
print('counts', {f: votes(f) for f in ['f2', 'f3', 'old']}, f'{ok} checks passed')
assert {f: votes(f) for f in ['f2', 'f3', 'old']} == {'f2': 0, 'f3': 1, 'old': 5}
