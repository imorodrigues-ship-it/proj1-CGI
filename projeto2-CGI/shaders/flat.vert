#version 300 es

const vec4 lightPosition = vec4(0.0, 1.8, 1.3, 1.0);

in vec4 a_position;
in vec4 a_normal;

uniform mat4 u_mModelView;
uniform mat4 u_mNormals;
uniform mat4 u_mProjection;

out vec3 v_normal;
out vec3 v_light;
out vec3 v_viewer;

void main() {
    vec3 posC = (u_mModelView * a_position).xyz;
    v_normal = (u_mNormals * a_normal).xyz;

    if(lightPosition.w == 0.0) v_light = normalize(lightPosition.xyz);
    else v_light = normalize(lightPosition.xyz - posC);

    v_viewer = vec3(0,0,1);
    gl_Position = u_mProjection * u_mModelView * a_position;
}