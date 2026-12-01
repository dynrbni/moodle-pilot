# Moodle integration

The target development server is the existing MoodleLab installation at `http://localhost:8000`. Moodle administrators can inspect exposed functions under **Site administration → Server → Web services → API Documentation**.

The desktop client will use the Mobile service token endpoint and official REST API. Remote Moodle URLs require HTTPS. Plain HTTP is reserved for loopback development. Installations that use browser-based SSO may need a distinct supported sign-in flow.

[Official Moodle External Services documentation](https://moodledev.io/docs/4.5/apis/subsystems/external)
