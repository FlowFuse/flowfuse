---
navTitle: Instance Settings
meta:
   description: Change a Node-RED instance's settings in FlowFuse, covering stack, environment, High Availability, editor, security, palette and alerts.
---

# Instance Settings

The Instance Settings allow you to customize many aspects of your Node-RED runtime.

To access them, click on an instance from the FlowFuse platform and select the **Settings** tab. The instance view also includes other tabs such as Overview, Devices, Version History, Assets, and Node-RED Logs.

You can also access all the same settings from within the immersive Node-RED editor. The settings drawer sits alongside the canvas without overlapping it, so you can adjust environment variables, manage snapshots, update the palette, and make other changes without leaving your flow. 

You can customize the drawer layout using the eye icon at the top of the drawer, which lets you move it from right to left, pin or unpin it, and toggle fullscreen mode.

![Instance settings drawer](./images/instance-settings.png)

Instance Settings are split into a number of sections:

- [Instance Settings](#instance-settings)
  - [General](#general)
    - [Change Stack](#change-stack)
    - [Copy Instance](#copy-instance)
    - [Import Instance](#import-instance)
    - [Suspend Instance](#suspend-instance)
    - [Delete Instance](#delete-instance)
  - [Environment](#environment)
  - [High Availability](#high-availability)
  - [Editor](#editor)
  - [Security](#security)
    - [None](#none)
    - [Basic Authentication](#basic-authentication)
    - [FlowFuse User Authentication](#flowfuse-user-authentication)
  - [Palette](#palette)
  - [Alerts](#alerts)

## General

This section includes several actions you can take on the instance:

### Change Stack

The Stack determines the version of Node-RED being used. If a new stack
is available, you can use this option to update your stack.

### Copy Instance

This allows you to create a copy of the instance in your team. 

### Import Instance

This allows you to take existing Node-RED flow and credential files and import them
into your instance.

### Suspend Instance

This stops the instance entirely.

### Delete Instance

If you're sure you don't want the instance anymore, this allows you to delete
it. You cannot undo deleting an instance. Devices assigned to the instance will be
unassigned from the instance and available to be reassigned to a new instance.

## Environment

This allows you to manage the environment variables. More information
on working with environment variables is available [here](./envvar.md).

## High Availability

This allows you to manage the HA settings of the instance. High Availability
is a Preview Feature. More information is available [here](./high-availability.md).

## Editor

This covers many options to customize the Node-RED editor. This includes:

 - Disabling the editor entirely
 - Modifying the paths the editor and dashboard are served on
 - Setting the header the dashboard reads the client IP from
 - Choosing which code editor to use in your Node-RED nodes
 - Setting a custom title for the editor
 - Choosing a light or dark theme for the editor
 - Controlling the runtime timezone
 - Controlling the use of node modules in function nodes

### Dashboard Client IP Header

Lets Dashboard see each visitor's real IP address (`msg._client.socketIp`) when
your instance is behind a reverse proxy. Without it, Dashboard sees the proxy's
address instead.

Enter the request header your proxy puts the visitor's IP in, for example
`x-real-ip`. Leave it empty if you're not sure. Requires a stack with launcher
3.4 or later, FlowFuse Dashboard 1.41.0 or later, and a restart of the
instance. See the
[Dashboard docs](https://dashboard.flowfuse.com/user/settings.html#clientipheader).

Use the header your front-most proxy sets, and only one it always sets itself,
otherwise visitors can fake their IP by sending it. With more than one proxy,
`x-real-ip` from an inner proxy holds the outer proxy's address, not the
visitor's. Dashboard reads the first entry of `x-forwarded-for`, so only use it
if your front-most proxy replaces that header rather than appending to it.

## Security

This allows you to modify the security settings of the runtime. In particular
this covers the security applied to any HTTP routes served by the runtime.

### None

The default option is not to apply any security - so any HTTP In nodes, or Node-RED
Dashboard can be accessed by anyone.

### Basic Authentication

You can optionally enable Basic Authentication, with a single hardcoded username
and password.

### FlowFuse User Authentication

Alternatively, with a licensed instance of FlowFuse, you can require anyone accessing 
those routes to be logged into FlowFuse. The hosted pages or API endpoints are only 
available for FlowFuse users who have access to the team on FlowFuse and the cloud 
instance.

If using FlowFuse user Authentication you can also generate HTTP Bearer tokens that
can be used to access APIs hosted in Instances with HTTP-in/HTTP-response nodes.

More information on using HTTP Access Tokens can be found [here](./http-access-tokens.md).

## Palette

This allows you to manage what extra nodes are installed inside Node-RED, as well
as any restrictions you want to apply to the Palette Manager within Node-RED.

It includes the option to add extra Node-RED Catalogue URLs and a `.npmrc` file
that will be deployed to the instance. Details of the `.npmrc` format can be found
[here](https://docs.npmjs.com/cli/v9/configuring-npm/npmrc)

## Alerts

Alerts are a feature designed to provide email notifications based on specific Auditlog events. This functionality ensures prompt awareness and response to critical events.

Users can configure alerts for the following Auditlog events:
- Node-RED has crashed
- Node-RED has been placed in Safe Mode

When configuring alerts, you can choose the recipients of these notifications:
- Team Owners
- Team Members
- Both Owners and Members
