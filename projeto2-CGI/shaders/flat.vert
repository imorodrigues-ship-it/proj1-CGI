#version 300 es

in vec4 a_position;
in vec4 a_normal;

uniform mat4 u_mModelView;
uniform mat4 u_mNormals;
uniform mat4 u_mProjection;

out vec3 v_posC;
out vec3 v_normal;
out vec3 v_viewer;

void main() {
    vec3 posC = (u_mModelView * a_position).xyz;
    v_posC = posC;
    v_normal = (u_mNormals * a_normal).xyz;

    v_viewer = vec3(0,0,1);
    gl_Position = u_mProjection * u_mModelView * a_position;
}